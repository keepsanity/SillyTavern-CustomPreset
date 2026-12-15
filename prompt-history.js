// 프롬프트별 백업. 프롬프트마다 최근 몇 개의 이전 버전을 사용자 파일에 보관하고 수정창에서 되돌린다.
import { getRequestHeaders } from '../../../../script.js';
import { promptManager } from '../../../openai.js';
import { createJsonDataStore, jsonFileTransport } from './json-data-store.js';
import { getActivePresetName } from './preset-utils.js';
import { getFeatureSettings, saveFeatureSettings } from './settings-store.js';
import { getPromptToolsContainer } from './translate.js';
import { L } from './translations.js';

export const PROMPT_HISTORY_LIMIT = 5;

const NAME_INPUT_ID = 'completion_prompt_manager_popup_entry_form_name';
const TEXTAREA_ID = 'completion_prompt_manager_popup_entry_form_prompt';
const SAVE_BUTTON_ID = 'completion_prompt_manager_popup_entry_form_save';

let store;

function isValidHistory(value) {
    const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
    return isObject(value) && Object.values(value).every(preset =>
        isObject(preset) && Object.values(preset).every(list =>
            Array.isArray(list) && list.every(entry => entry && typeof entry.content === 'string')));
}

export async function initPromptHistoryStorage() {
    store = createJsonDataStore({
        settings: getFeatureSettings(), key: 'promptHistory', empty: {},
        validate: isValidHistory,
        merge: (file, legacy) => ({ ...file, ...legacy }),
        saveSettings: saveFeatureSettings,
        ...jsonFileTransport('SillyTavern-CustomPreset-prompt-history.json', getRequestHeaders),
    });
    return store.init();
}

// 새 버전을 맨 앞에 넣는다. 직전 것과 같으면 null을 돌려준다.
export function pushPromptVersion(list, entry, limit = PROMPT_HISTORY_LIMIT) {
    const latest = list[0];
    if (latest && latest.content === entry.content && (latest.name || '') === (entry.name || '')) return null;
    return [entry, ...list].slice(0, limit);
}

function setOwn(target, key, value) {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

function getVersions(presetName, promptId) {
    const preset = store.get()[presetName];
    const list = preset && Object.hasOwn(preset, promptId) ? preset[promptId] : null;
    return Array.isArray(list) ? list : [];
}

async function recordVersion(presetName, promptId, version) {
    if (!pushPromptVersion(getVersions(presetName, promptId), version)) return false;
    await store.update(data => {
        if (!Object.hasOwn(data, presetName)) setOwn(data, presetName, {});
        const preset = data[presetName];
        const next = pushPromptVersion(Object.hasOwn(preset, promptId) ? preset[promptId] : [], version);
        if (next) setOwn(preset, promptId, next);
    });
    return true;
}

async function deleteVersion(presetName, promptId, savedAt) {
    await store.update(data => {
        const preset = Object.hasOwn(data, presetName) ? data[presetName] : null;
        if (!preset || !Object.hasOwn(preset, promptId)) return;
        const next = preset[promptId].filter(entry => entry.savedAt !== savedAt);
        if (next.length) setOwn(preset, promptId, next);
        else delete preset[promptId];
        if (!Object.keys(preset).length) delete data[presetName];
    });
}

function reportFailure(error) {
    console.error('[CustomPreset] Prompt history failed:', error);
    toastr.error(L.promptHistoryFailed(error?.message || String(error)));
}

export function isPromptHistoryEnabled() {
    return getFeatureSettings().showPromptHistoryFeature !== false;
}

// 저장 직전에 부른다. 이름이나 내용이 바뀌면 바뀌기 전 버전을 보관한다.
export function capturePromptBeforeSave(promptId) {
    const settings = getFeatureSettings();
    if (!isPromptHistoryEnabled() || settings.autoPromptHistory === false) return;
    const old = promptManager?.getPromptById?.(promptId);
    const textarea = document.getElementById(TEXTAREA_ID);
    const nameInput = document.getElementById(NAME_INPUT_ID);
    if (!old || old.marker || !textarea || textarea.disabled) return;
    const oldContent = typeof old.content === 'string' ? old.content : '';
    const oldName = old.name || '';
    if (!oldContent.trim()) return;
    if (oldContent === textarea.value && oldName === (nameInput?.value ?? oldName)) return;
    const presetName = getActivePresetName();
    if (!presetName) return;
    recordVersion(presetName, promptId, { name: oldName, content: oldContent, savedAt: Date.now(), auto: true })
        .then(() => updateHistoryButtonCount(promptId))
        .catch(reportFailure);
}

export async function onPromptHistoryPresetRenamed(oldName, newName) {
    if (!oldName || !newName || oldName === newName || !Object.hasOwn(store.get(), oldName)) return;
    try {
        await store.update(data => {
            if (!Object.hasOwn(data, newName)) setOwn(data, newName, data[oldName]);
            delete data[oldName];
        });
    } catch (error) {
        reportFailure(error);
    }
}

export async function onPromptHistoryPresetDeleted(name) {
    if (!name || !Object.hasOwn(store.get(), name)) return;
    try {
        await store.update(data => { delete data[name]; });
    } catch (error) {
        reportFailure(error);
    }
}

function updateHistoryButtonCount(promptId) {
    const count = document.getElementById('custom_preset_history_count');
    const saveBtn = document.getElementById(SAVE_BUTTON_ID);
    if (!count || saveBtn?.dataset?.pmPrompt !== promptId) return;
    const total = getVersions(getActivePresetName(), promptId).length;
    count.textContent = total ? String(total) : '';
}

function showPromptHistoryModal(promptId) {
    const presetName = getActivePresetName();
    const nameInput = document.getElementById(NAME_INPUT_ID);
    const textarea = document.getElementById(TEXTAREA_ID);
    if (!presetName || !textarea) return;

    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay';
    // 그림자는 바깥 틀에, 스크롤은 안쪽에 둔다
    const frame = document.createElement('div');
    frame.className = 'custom_preset_position_modal custom_preset_compare_modal custom_preset_history_modal';
    const modal = document.createElement('div');
    modal.className = 'custom_preset_modal_scroll';
    frame.appendChild(modal);
    const removeModal = () => {
        overlay.remove();
        frame.remove();
    };

    const title = document.createElement('h3');
    title.textContent = L.promptHistoryTitle((nameInput?.value || '').trim() || promptId);

    const desc = document.createElement('div');
    desc.className = 'custom_preset_history_desc';
    desc.textContent = L.promptHistoryDesc(PROMPT_HISTORY_LIMIT);

    const list = document.createElement('div');
    list.className = 'custom_preset_history_list';

    const renderList = () => {
        list.innerHTML = '';
        const versions = getVersions(presetName, promptId);
        if (!versions.length) {
            const empty = document.createElement('div');
            empty.className = 'custom_preset_history_empty';
            empty.textContent = L.promptHistoryEmpty;
            list.appendChild(empty);
            return;
        }
        for (const version of versions) {
            const item = document.createElement('div');
            item.className = 'custom_preset_history_item';

            const head = document.createElement('button');
            head.type = 'button';
            head.className = 'custom_preset_history_head';
            const when = document.createElement('span');
            when.className = 'custom_preset_history_when';
            when.textContent = new Date(version.savedAt || 0).toLocaleString();
            const meta = document.createElement('span');
            meta.className = 'custom_preset_history_meta';
            meta.textContent = `${version.auto ? L.promptHistoryAuto : L.promptHistoryManual} · ${L.promptHistoryChars(version.content.length)}`;
            const versionName = document.createElement('span');
            versionName.className = 'custom_preset_history_name';
            versionName.textContent = version.name || '';
            head.append(when, meta, versionName);

            const body = document.createElement('div');
            body.className = 'custom_preset_history_body';
            body.style.display = 'none';
            const preview = document.createElement('textarea');
            preview.className = 'text_pole custom_preset_compare_textarea custom_preset_history_preview';
            preview.readOnly = true;
            preview.value = version.content;
            const actions = document.createElement('div');
            actions.className = 'custom_preset_history_actions';

            const restoreBtn = document.createElement('button');
            restoreBtn.type = 'button';
            restoreBtn.className = 'menu_button';
            restoreBtn.innerHTML = `<i class="fa-solid fa-clock-rotate-left"></i> ${L.promptHistoryRestore}`;
            restoreBtn.addEventListener('click', () => {
                if (nameInput && version.name) {
                    nameInput.value = version.name;
                    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
                }
                textarea.value = version.content;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                toastr.info(L.promptHistoryRestored);
                removeModal();
            });

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'menu_button custom_preset_translate_delete_btn';
            deleteBtn.innerHTML = `<i class="fa-solid fa-trash"></i> ${L.promptHistoryDelete}`;
            deleteBtn.addEventListener('click', async () => {
                deleteBtn.disabled = true;
                try {
                    await deleteVersion(presetName, promptId, version.savedAt);
                } catch (error) {
                    reportFailure(error);
                }
                renderList();
                updateHistoryButtonCount(promptId);
            });

            actions.append(restoreBtn, deleteBtn);
            body.append(preview, actions);
            head.addEventListener('click', () => {
                body.style.display = body.style.display === 'none' ? '' : 'none';
            });
            item.append(head, body);
            list.appendChild(item);
        }
    };

    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_history_footer';

    const backupBtn = document.createElement('button');
    backupBtn.type = 'button';
    backupBtn.className = 'menu_button';
    backupBtn.innerHTML = `<i class="fa-solid fa-floppy-disk"></i> ${L.promptHistoryBackupNow}`;
    backupBtn.disabled = !textarea.value.trim();
    backupBtn.addEventListener('click', async () => {
        backupBtn.disabled = true;
        try {
            const saved = await recordVersion(presetName, promptId, {
                name: (nameInput?.value || '').trim(), content: textarea.value, savedAt: Date.now(), auto: false,
            });
            if (saved) toastr.success(L.promptHistorySaved);
            else toastr.info(L.promptHistorySame);
        } catch (error) {
            reportFailure(error);
        }
        backupBtn.disabled = false;
        renderList();
        updateHistoryButtonCount(promptId);
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'menu_button';
    closeBtn.textContent = L.batchClose;
    closeBtn.addEventListener('click', removeModal);

    btnRow.append(backupBtn, closeBtn);
    modal.append(title, desc, list, btnRow);

    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', removeModal);

    renderList();
    document.body.append(overlay, frame);
    requestAnimationFrame(() => {
        frame.style.top = Math.max(10, (window.innerHeight - frame.offsetHeight) / 2) + 'px';
        frame.style.left = Math.max(10, (window.innerWidth - frame.offsetWidth) / 2) + 'px';
    });
}

export function ensureHistoryButtonInPopup() {
    document.getElementById('custom_preset_history_btn')?.remove();
    if (!isPromptHistoryEnabled()) return;
    const editPopup = document.getElementById('completion_prompt_manager_popup_edit');
    const promptLabel = editPopup?.querySelector(`label[for="${TEXTAREA_ID}"]`);
    const flexRow = promptLabel?.closest('.flex1')?.parentElement;
    const promptId = document.getElementById(SAVE_BUTTON_ID)?.dataset?.pmPrompt;
    const textarea = document.getElementById(TEXTAREA_ID);
    if (!flexRow || !promptId || !textarea || textarea.disabled) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'custom_preset_history_btn';
    button.className = 'menu_button custom_preset_translate_btn custom_preset_history_btn';
    button.title = L.promptHistoryButtonTitle;
    button.setAttribute('aria-label', L.promptHistoryButtonTitle);
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-clock-rotate-left';
    const count = document.createElement('span');
    count.id = 'custom_preset_history_count';
    button.append(icon, count);
    button.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        showPromptHistoryModal(promptId);
    });
    getPromptToolsContainer(flexRow).appendChild(button);
    updateHistoryButtonCount(promptId);
}
