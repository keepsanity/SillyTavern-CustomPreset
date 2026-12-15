// 프리셋 일괄 번역. 프롬프트를 하나씩 순서대로 번역하고, 창을 닫아도 계속 돈다.
import { promptManager } from '../../../openai.js';
import { getActivePresetName } from './preset-utils.js';
import { getFeatureSettings } from './settings-store.js';
import { applyTranslatedNamesToList, getStoredTranslation, getTranslationBlocker, getTranslationChunkLimit, isGoogleTranslation, isNameTranslationEnabled, needsTranslation, saveTranslations, translatePromptEntry, splitForTranslation } from './translate.js';
import { L } from './translations.js';

const BUTTON_ID = 'custom_preset_batch_translate_btn';
const SAVE_EVERY = 5;
const MAX_FAILURES_IN_A_ROW = 3;

let job = null;
const listeners = new Set();

// 번역 대상 고르기. lookup(id)는 저장된 번역을 돌려준다.
export function pickBatchTargets(prompts, enabledIds, lookup, { mode = 'missing', enabledOnly = false, names = false } = {}) {
    return (prompts || [])
        .filter(p => p && !p.marker && typeof p.content === 'string' && p.content.trim())
        .filter(p => !enabledOnly || enabledIds.has(p.identifier))
        .filter(p => mode === 'all' || needsTranslation(lookup(p.identifier), { name: p.name || '', content: p.content }, names))
        .map(p => ({ id: p.identifier, name: p.name || '', label: p.name || p.identifier, content: p.content }));
}

function collectTargets(options) {
    const prompts = promptManager?.serviceSettings?.prompts ?? [];
    let order = [];
    try {
        order = promptManager.getPromptOrderForCharacter(promptManager.activeCharacter) ?? [];
    } catch {
        order = [];
    }
    const enabledIds = new Set(order.filter(entry => entry?.enabled).map(entry => entry.identifier));
    return pickBatchTargets(prompts, enabledIds, getStoredTranslation, { ...options, names: isNameTranslationEnabled() });
}

// 이 프롬프트에 요청이 몇 번 나갈지
function countRequests(target, force) {
    const previous = force ? null : getStoredTranslation(target.id);
    const chunks = splitForTranslation(target.content, getTranslationChunkLimit()).filter(chunk => chunk.text.trim()).length;
    const needContent = needsTranslation(previous, { name: '', content: target.content }, false);
    const needName = isNameTranslationEnabled() && !!target.name.trim()
        && !(previous?.translatedName && previous.name === target.name);
    if (!needContent) return needName ? 1 : 0;
    const bundled = needName && !isGoogleTranslation() && chunks === 1;
    return chunks + (needName && !bundled ? 1 : 0);
}

function emit() {
    updateBatchButton();
    for (const listener of listeners) {
        try {
            listener();
        } catch (error) {
            console.error('[CustomPreset] Batch translation listener failed:', error);
        }
    }
}

async function runBatch(targets, force) {
    const current = {
        total: targets.length, done: 0, ok: 0, failed: [], running: true,
        cancelled: false, stopReason: '', current: '', controller: new AbortController(),
    };
    // 도중에 다른 프리셋으로 바꿔도 시작한 프리셋에 저장한다
    const presetName = getActivePresetName();
    job = current;
    const buffer = {};
    let failuresInARow = 0;
    const flush = async () => {
        const ids = Object.keys(buffer);
        if (!ids.length) return;
        await saveTranslations({ ...buffer }, { refreshList: false, presetName });
        for (const id of ids) delete buffer[id];
    };

    for (const target of targets) {
        if (current.cancelled) break;
        current.current = target.label;
        emit();
        try {
            const entry = await translatePromptEntry(target, force ? null : getStoredTranslation(target.id, presetName, target.content), current.controller.signal);
            if (current.cancelled) break;
            buffer[target.id] = entry;
            current.ok += 1;
            failuresInARow = 0;
        } catch (error) {
            if (current.cancelled) break;
            console.warn('[CustomPreset] Batch translation item failed:', target.label, error);
            current.failed.push({ name: target.label, message: error?.message || String(error) });
            failuresInARow += 1;
        }
        current.done += 1;
        if (Object.keys(buffer).length >= SAVE_EVERY) {
            // 중간 저장이 실패해도 결과는 버퍼에 남아 마지막에 다시 시도한다
            await flush().catch(error => console.warn('[CustomPreset] Batch checkpoint failed:', error));
        }
        if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
            current.stopReason = 'failures';
            break;
        }
    }

    try {
        await flush();
    } catch (error) {
        console.error('[CustomPreset] Batch translation save failed:', error);
        current.stopReason = 'save';
        toastr.error(L.batchSaveFailed(error?.message || String(error)));
    }
    current.running = false;
    current.current = '';
    applyTranslatedNamesToList();
    emit();

    if (current.stopReason === 'failures') toastr.error(L.batchStoppedFailures);
    else if (current.cancelled) toastr.info(L.batchStopped(current.ok, current.total));
    else if (current.stopReason !== 'save') {
        const notify = current.failed.length ? toastr.warning : toastr.success;
        notify(L.batchDone(current.ok, current.failed.length));
    }
}

function stopBatch() {
    if (!job?.running) return;
    job.cancelled = true;
    job.controller.abort();
    emit();
}

function updateBatchButton() {
    const label = document.querySelector(`#${BUTTON_ID} span`);
    if (!label) return;
    label.textContent = job?.running ? L.batchTranslateRunning(job.done, job.total) : L.batchTranslateButton;
}

function showBatchTranslateModal() {
    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay';
    // 그림자는 바깥 틀에, 스크롤은 안쪽에 둔다
    const frame = document.createElement('div');
    frame.className = 'custom_preset_position_modal custom_preset_batch_modal';
    const modal = document.createElement('div');
    modal.className = 'custom_preset_modal_scroll';
    frame.appendChild(modal);
    const options = { mode: 'missing', enabledOnly: false };

    const render = () => {
        modal.innerHTML = '';
        const title = document.createElement('h3');
        title.textContent = L.batchTitle;
        modal.appendChild(title);

        const footer = document.createElement('div');
        footer.className = 'custom_preset_batch_footer';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'menu_button';
        closeBtn.textContent = L.batchClose;
        closeBtn.addEventListener('click', removeModal);

        if (job?.running) {
            const progress = document.createElement('div');
            progress.className = 'custom_preset_batch_progress';
            progress.textContent = L.batchProgress(job.done, job.total, job.ok, job.failed.length);
            const bar = document.createElement('div');
            bar.className = 'custom_preset_batch_bar';
            const fill = document.createElement('div');
            fill.style.width = `${job.total ? Math.round(job.done / job.total * 100) : 0}%`;
            bar.appendChild(fill);
            const now = document.createElement('div');
            now.className = 'custom_preset_batch_note';
            now.textContent = job.current ? L.batchCurrent(job.current) : '';
            const note = document.createElement('div');
            note.className = 'custom_preset_batch_note';
            note.textContent = L.batchBackgroundNote;

            const stopBtn = document.createElement('button');
            stopBtn.type = 'button';
            stopBtn.className = 'menu_button';
            stopBtn.innerHTML = `<i class="fa-solid fa-stop"></i> ${L.batchStop}`;
            stopBtn.disabled = job.cancelled;
            stopBtn.addEventListener('click', stopBatch);

            footer.append(stopBtn, closeBtn);
            modal.append(progress, bar, now, note, footer);
            return;
        }

        const blocker = getTranslationBlocker();
        const allTargets = collectTargets({ mode: 'all', enabledOnly: options.enabledOnly });
        const missingTargets = collectTargets({ mode: 'missing', enabledOnly: options.enabledOnly });
        // 번역된 게 하나도 없거나 전부 최신이면 고를 게 없다
        const hasChoice = missingTargets.length > 0 && missingTargets.length < allTargets.length;
        if (!hasChoice) options.mode = missingTargets.length ? 'missing' : 'all';
        const targets = options.mode === 'all' ? allTargets : missingTargets;

        const modes = document.createElement('div');
        modes.className = 'custom_preset_batch_options';
        if (hasChoice) {
            const choices = [
                ['missing', L.batchModeMissing, missingTargets.length],
                ['all', L.batchModeAll, allTargets.length],
            ];
            for (const [value, text, count] of choices) {
                const choice = document.createElement('button');
                choice.type = 'button';
                choice.className = 'custom_preset_batch_choice';
                choice.classList.toggle('active', options.mode === value);
                const name = document.createElement('span');
                name.textContent = text;
                const amount = document.createElement('span');
                amount.className = 'custom_preset_batch_choice_count';
                amount.textContent = L.batchCount(count);
                choice.append(name, amount);
                choice.addEventListener('click', () => {
                    options.mode = value;
                    render();
                });
                modes.appendChild(choice);
            }
        } else if (allTargets.length && !missingTargets.length) {
            const done = document.createElement('div');
            done.className = 'custom_preset_batch_note';
            done.textContent = L.batchAllDone;
            modes.appendChild(done);
        }
        const enabledLabel = document.createElement('label');
        enabledLabel.className = 'checkbox_label custom_preset_batch_check';
        const enabledBox = document.createElement('input');
        enabledBox.type = 'checkbox';
        enabledBox.checked = options.enabledOnly;
        enabledBox.addEventListener('change', () => {
            options.enabledOnly = enabledBox.checked;
            render();
        });
        const enabledText = document.createElement('span');
        enabledText.textContent = L.batchEnabledOnly;
        enabledLabel.append(enabledBox, enabledText);
        modes.appendChild(enabledLabel);

        const summary = document.createElement('div');
        summary.className = 'custom_preset_batch_summary';
        if (blocker) {
            summary.textContent = blocker;
        } else if (!targets.length) {
            summary.textContent = L.batchNothing;
        } else {
            // 제목만 번역하면 되는 프롬프트는 본문 글자 수를 세지 않는다
            const force = options.mode === 'all';
            const chars = targets.reduce((sum, target) => sum + target.name.length
                + (force || needsTranslation(getStoredTranslation(target.id), { name: '', content: target.content }, false) ? target.content.length : 0), 0);
            const requests = targets.reduce((sum, target) => sum + countRequests(target, options.mode === 'all'), 0);
            summary.textContent = L.batchSummary(targets.length, chars.toLocaleString(), requests);
        }

        const note = document.createElement('div');
        note.className = 'custom_preset_batch_note';
        note.textContent = L.batchBackgroundNote;

        const startBtn = document.createElement('button');
        startBtn.type = 'button';
        startBtn.className = 'menu_button';
        startBtn.innerHTML = `<i class="fa-solid fa-language"></i> ${!hasChoice && !missingTargets.length ? L.batchRestart : L.batchStart}`;
        startBtn.disabled = !!blocker || !targets.length;
        startBtn.addEventListener('click', () => {
            if (job?.running) return;
            runBatch(collectTargets(options), options.mode === 'all');
        });

        modal.append(modes, summary, note);

        if (job && !job.running) {
            const last = document.createElement('div');
            last.className = 'custom_preset_batch_last';
            const head = document.createElement('div');
            head.textContent = `${L.batchLastResult}: ${L.batchProgress(job.done, job.total, job.ok, job.failed.length)}`;
            last.appendChild(head);
            if (job.failed.length) {
                const failed = document.createElement('div');
                failed.className = 'custom_preset_batch_note';
                failed.textContent = `${L.batchFailedList}: ${job.failed.map(item => item.name).join(', ')}`;
                last.appendChild(failed);
            }
            modal.appendChild(last);
        }

        footer.append(startBtn, closeBtn);
        modal.appendChild(footer);
    };

    function removeModal() {
        listeners.delete(render);
        overlay.remove();
        frame.remove();
    }

    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', removeModal);

    listeners.add(render);
    render();
    document.body.append(overlay, frame);
    requestAnimationFrame(() => {
        frame.style.top = Math.max(10, (window.innerHeight - frame.offsetHeight) / 2) + 'px';
        frame.style.left = Math.max(10, (window.innerWidth - frame.offsetWidth) / 2) + 'px';
    });
}

export function isBatchTranslateEnabled() {
    return !!getFeatureSettings().showTranslateFeature;
}

export function createBatchTranslateButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = BUTTON_ID;
    button.className = 'menu_button';
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-language';
    const label = document.createElement('span');
    label.textContent = L.batchTranslateButton;
    button.append(icon, label);
    button.addEventListener('click', showBatchTranslateModal);
    return button;
}
