// 프롬프트 번역. 연결 프로필로 번역을 돌리고 결과를 사용자별 JSON 파일에 저장한다.
import { getRequestHeaders } from '../../../../script.js';
import { getCurrentLocale } from '../../../i18n.js';
import { getFeatureSettings } from './settings-store.js';
import { L } from './translations.js';

import { promptManager } from '../../../openai.js';
import { getActivePresetName } from './preset-utils.js';
import { SHARED_TRANSLATIONS, getStoredTranslations, updateStoredTranslations } from './translation-storage.js';

function setOwn(target, key, value) {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

function ownEntry(all, presetName, promptId) {
    const bucket = Object.hasOwn(all, presetName) ? all[presetName] : null;
    return bucket && Object.hasOwn(bucket, promptId) ? bucket[promptId] : null;
}

// 이 프리셋의 번역을 찾는다. 없으면 같은 ID이고 본문이 똑같은 다른 프리셋의 번역을 빌려 쓴다.
// 이 프리셋에 항목이 있는데 번역문이 비어 있으면 지운 것이므로 빌려 쓰지 않는다.
export function findTranslation(all, presetName, promptId, content) {
    const own = ownEntry(all, presetName, promptId);
    if (own) return own.translated ? own : null;
    if (typeof content !== 'string' || !content.trim()) return null;
    for (const name of Object.keys(all)) {
        if (name === presetName) continue;
        const entry = ownEntry(all, name, promptId);
        if (entry?.translated && entry.original.trim() === content.trim()) return entry;
    }
    return null;
}

export function getStoredTranslation(promptId, presetName = getActivePresetName(), content = undefined) {
    const source = content === undefined ? promptManager?.getPromptById?.(promptId)?.content : content;
    return findTranslation(getStoredTranslations(), presetName, promptId, source);
}

// 저장된 번역이 지금 원문과 맞는지
export function isTranslationCurrent(entry, content) {
    return !!entry?.translated && (entry.original || '').trim() === (content || '').trim();
}

export async function saveTranslations(entries, { refreshList = true, presetName = getActivePresetName() } = {}) {
    await updateStoredTranslations(data => {
        if (!Object.hasOwn(data, presetName)) setOwn(data, presetName, {});
        for (const [promptId, value] of Object.entries(entries)) setOwn(data[presetName], promptId, value);
    });
    if (refreshList) applyTranslatedNamesToList();
}

// 프리셋 이름이 바뀌면 번역 묶음도 따라간다
export async function onTranslationPresetRenamed(oldName, newName) {
    if (!oldName || !newName || oldName === newName || !Object.hasOwn(getStoredTranslations(), oldName)) return;
    try {
        await updateStoredTranslations(data => {
            setOwn(data, newName, { ...data[oldName], ...(Object.hasOwn(data, newName) ? data[newName] : {}) });
            delete data[oldName];
        });
    } catch (error) {
        console.error('[CustomPreset] Translation rename follow failed:', error);
    }
}

// 프리셋이 지워지면 그 번역은 공용 묶음으로 넘겨, 같은 본문을 쓰는 다른 프리셋이 계속 빌려 쓰게 한다
export async function onTranslationPresetDeleted(name) {
    if (!name || !Object.hasOwn(getStoredTranslations(), name)) return;
    try {
        await updateStoredTranslations(data => {
            const shared = Object.hasOwn(data, SHARED_TRANSLATIONS) ? data[SHARED_TRANSLATIONS] : {};
            for (const [promptId, entry] of Object.entries(data[name])) {
                // 공용 묶음에 이미 있는 번역은 다른 프리셋이 쓰고 있을 수 있어 덮어쓰지 않는다
                if (entry.translated && !Object.hasOwn(shared, promptId)) setOwn(shared, promptId, entry);
            }
            setOwn(data, SHARED_TRANSLATIONS, shared);
            delete data[name];
        });
    } catch (error) {
        console.error('[CustomPreset] Translation delete follow failed:', error);
    }
}

export function isNameTranslationEnabled() {
    const settings = getFeatureSettings();
    return !!settings.showTranslateFeature && settings.translatePromptNames !== false;
}

function hasCurrentName(entry, name) {
    return !!entry?.translatedName && entry.name === name;
}

// 본문이나 제목 중 다시 번역할 게 있는지
export function needsTranslation(entry, { name, content }, wantName) {
    if (!isTranslationCurrent(entry, content)) return true;
    return !!wantName && !!(name || '').trim() && !hasCurrentName(entry, name);
}

// "<title>…</title><body>…</body>" 응답에서 제목과 본문을 갈라낸다. 형식이 깨졌으면 null.
export function parseTitledTranslation(text) {
    const match = /^\s*<title>([\s\S]*?)<\/title>\s*<body>([\s\S]*?)<\/body>\s*$/.exec(text || '');
    const name = match?.[1].replace(/\s*\n\s*/g, ' ').trim();
    const content = match?.[2].trim();
    return name && content ? { name, content } : null;
}

async function deleteStoredTranslation(promptId) {
    const presetName = getActivePresetName();
    const content = promptManager?.getPromptById?.(promptId)?.content;
    await updateStoredTranslations(data => {
        if (Object.hasOwn(data, presetName)) delete data[presetName][promptId];
        // 다른 프리셋 번역이 다시 빌려와지지 않게 빈 항목을 남긴다
        if (findTranslation(data, presetName, promptId, content)) {
            if (!Object.hasOwn(data, presetName)) setOwn(data, presetName, {});
            setOwn(data[presetName], promptId, { original: typeof content === 'string' ? content : '', translated: '', translatedAt: Date.now() });
        }
    });
    applyTranslatedNamesToList();
}

function buildTranslationPrompt(content) {
    const settings = getFeatureSettings();
    const template = (settings.translationPromptTemplate || '').trim() || L.translationDefault;
    if (template.includes('{content}')) {
        return template.replace('{content}', () => content);
    }
    return `${template}\n\n${content}`;
}

function splitPieces(text, separator) {
    const parts = text.split(separator);
    const out = [];
    for (let i = 0; i < parts.length; i += 2) out.push({ text: parts[i], sep: parts[i + 1] ?? '' });
    return out;
}

// 긴 원문을 문단(안 되면 줄) 경계에서 나눈다. 조각을 이어 붙이면 원문과 같다.
export function splitForTranslation(text, limit = 8000) {
    if (text.length <= limit) return [{ text, sep: '' }];
    const units = splitPieces(text, /(\n{2,})/).flatMap(unit => {
        if (unit.text.length <= limit) return [unit];
        const lines = splitPieces(unit.text, /(\n)/);
        lines[lines.length - 1].sep += unit.sep;
        return lines;
    }).flatMap(unit => {
        // 줄바꿈이 없는 긴 줄은 공백에서 자른다
        if (unit.text.length <= limit) return [unit];
        const parts = [];
        let rest = unit.text;
        while (rest.length > limit) {
            const space = rest.lastIndexOf(' ', limit);
            const cut = space > limit / 2 ? space + 1 : limit;
            parts.push({ text: rest.slice(0, cut), sep: '' });
            rest = rest.slice(cut);
        }
        parts.push({ text: rest, sep: unit.sep });
        return parts;
    });
    const chunks = [];
    let current = null;
    for (const unit of units) {
        if (current && current.text.length + current.sep.length + unit.text.length <= limit) {
            current.text += current.sep + unit.text;
            current.sep = unit.sep;
        } else {
            if (current) chunks.push(current);
            current = { ...unit };
        }
    }
    if (current) chunks.push(current);
    return chunks;
}

export function isGoogleTranslation() {
    return getFeatureSettings().translationProvider === 'google';
}

// 한 번에 보내는 글자 수. 구글은 요청당 한계가 낮다.
export function getTranslationChunkLimit() {
    return isGoogleTranslation() ? 4000 : 8000;
}

export function getGoogleTargetLanguage() {
    const custom = (getFeatureSettings().translationGoogleLang || '').trim();
    if (custom) return custom;
    const locale = String(getCurrentLocale?.() || '').toLowerCase();
    if (locale.startsWith('zh')) return locale === 'zh-tw' ? 'zh-TW' : 'zh-CN';
    return locale.split('-')[0] || 'ko';
}

// 구글이 매크로·태그를 번역하지 못하게 번호표로 바꿔 둔다
export function protectTranslationTokens(text) {
    const tokens = [];
    const masked = text.replace(/\{\{[^{}]*\}\}|<\/?[A-Za-z][^<>\n]*>/g, (match) => {
        tokens.push(match);
        return `⟦${tokens.length - 1}⟧`;
    });
    return { masked, tokens };
}

export function restoreTranslationTokens(text, tokens) {
    return text.replace(/⟦\s*(\d+)\s*⟧/g, (match, index) => tokens[Number(index)] ?? match);
}

async function requestGoogleChunk(text, signal) {
    const { masked, tokens } = protectTranslationTokens(text);
    const response = await fetch('/api/translate/google', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({ text: masked, lang: getGoogleTargetLanguage() }),
        signal: signal ?? undefined,
    });
    if (!response.ok) throw new Error(`Google ${response.status}`);
    const translated = restoreTranslationTokens(await response.text(), tokens).trim();
    if (!translated) throw new Error('empty response');
    // 연달아 보내면 구글이 잠깐 막는다
    await new Promise(resolve => setTimeout(resolve, 300));
    return translated;
}

// 번역을 못 돌리는 이유가 있으면 그 안내문을 돌려준다
export function getTranslationBlocker() {
    if (isGoogleTranslation()) return null;
    if (!getFeatureSettings().translationProfileId) return L.translateNoProfile;
    const context = (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) ? SillyTavern.getContext() : null;
    if (!context?.ConnectionManagerRequestService) return L.translateNoConnectionManager;
    return null;
}

// 번역 프로필이 Vertex AI인지
export function isVertexTranslationProfile() {
    try {
        const context = SillyTavern.getContext();
        const profile = context.extensionSettings?.connectionManager?.profiles?.find(p => p.id === getFeatureSettings().translationProfileId);
        return context.CONNECT_API_MAP?.[profile?.api]?.source === 'vertexai';
    } catch {
        return false;
    }
}

// Vertex AI 프로필이면 고른 방식을 요청에 실어 보낸다. 고르지 않았으면 ST 설정을 따른다.
function getVertexOverride() {
    const mode = getFeatureSettings().translationVertexAuthMode;
    return (mode === 'express' || mode === 'full') && isVertexTranslationProfile() ? { vertexai_auth_mode: mode } : {};
}

async function requestChunk(text, signal, titled = false) {
    if (isGoogleTranslation()) return requestGoogleChunk(text, signal);
    const context = SillyTavern.getContext();
    const messages = [
        { role: 'system', content: 'You are a professional translator. Output ONLY the translated text without any commentary.'
            + (titled ? ' The input has a <title> part and a <body> part. Translate both and keep the <title>, </title>, <body> and </body> tags exactly as they are.' : '') },
        { role: 'user', content: buildTranslationPrompt(text) },
    ];
    const response = await context.ConnectionManagerRequestService.sendRequest(
        getFeatureSettings().translationProfileId,
        messages,
        32000,
        { stream: false, signal, extractData: true, includePreset: false, includeInstruct: false },
        getVertexOverride(),
    );

    let translated = '';
    if (typeof response === 'string') {
        translated = response;
    } else if (response?.choices?.[0]?.message) {
        translated = response.choices[0].message.content || '';
    } else {
        translated = response?.content || response?.message || '';
    }
    translated = (translated || '').trim();
    if (!translated) throw new Error('empty response');
    return translated;
}

// 번역문만 돌려준다. 저장은 부르는 쪽이 한다.
export async function requestTranslation(content, signal = null) {
    const blocker = getTranslationBlocker();
    if (blocker) throw new Error(blocker);
    let out = '';
    for (const chunk of splitForTranslation(content, getTranslationChunkLimit())) {
        if (signal?.aborted) throw new Error('aborted');
        out += (chunk.text.trim() ? await requestChunk(chunk.text, signal) : chunk.text) + chunk.sep;
    }
    return out.trim();
}

// 제목과 본문을 번역해 저장할 항목을 만든다. previous에서 아직 맞는 쪽은 다시 번역하지 않는다.
export async function translatePromptEntry({ name, content }, previous = null, signal = null) {
    const wantName = isNameTranslationEnabled() && !!(name || '').trim();
    const needContent = !isTranslationCurrent(previous, content);
    const needName = wantName && !hasCurrentName(previous, name);
    let translated = needContent ? null : previous.translated;
    let translatedName = needName ? null : (wantName ? previous.translatedName : '');

    // AI 번역은 제목과 본문을 한 요청에 묶는다. 형식이 깨지면 아래에서 따로 보낸다.
    if (needContent && needName && !isGoogleTranslation() && !getTranslationBlocker()
        && splitForTranslation(content, getTranslationChunkLimit()).length === 1) {
        const parsed = parseTitledTranslation(await requestChunk(`<title>${name}</title>\n<body>\n${content}\n</body>`, signal, true));
        if (parsed) {
            translated = parsed.content;
            translatedName = parsed.name;
        }
    }
    if (translated === null) translated = await requestTranslation(content, signal);
    if (translatedName === null) translatedName = (await requestTranslation(name, signal)).replace(/\s*\n\s*/g, ' ');

    const entry = { original: content, translated, translatedAt: Date.now() };
    if (translatedName) {
        entry.name = name;
        entry.translatedName = translatedName;
    }
    return entry;
}

function getPopupPromptName() {
    return document.getElementById('completion_prompt_manager_popup_entry_form_name')?.value || '';
}

// 번역 결과가 원래 이름과 똑같으면 보여줄 필요가 없다
function isDistinctName(translatedName, name) {
    return !!translatedName && translatedName.trim().toLowerCase() !== (name || '').trim().toLowerCase();
}

// 수정창 이름 칸 아래에 번역된 제목을 보여준다
function renderNameTranslation(promptId) {
    document.getElementById('custom_preset_translated_name')?.remove();
    const nameInput = document.getElementById('completion_prompt_manager_popup_entry_form_name');
    const entry = promptId && isNameTranslationEnabled() ? getStoredTranslation(promptId) : null;
    if (!nameInput || !entry) return;
    const line = document.createElement('input');
    line.id = 'custom_preset_translated_name';
    line.type = 'text';
    line.className = 'text_pole custom_preset_translated_name';
    line.placeholder = L.translatedNamePlaceholder;
    line.value = entry.translatedName || '';
    // 칸을 벗어날 때 고친 번역 제목을 저장한다. 비우면 번역 제목을 지운다.
    line.addEventListener('change', async () => {
        const current = getStoredTranslation(promptId);
        const translatedName = line.value.trim();
        if (!current || translatedName === (current.translatedName || '')) return;
        const { name: _name, translatedName: _translatedName, ...rest } = current;
        const next = translatedName ? { ...rest, name: nameInput.value, translatedName } : rest;
        try {
            await saveTranslations({ [promptId]: next });
            toastr.success(L.translationEdited);
        } catch (err) {
            console.error('[CustomPreset] Translated name edit failed:', err);
            toastr.error(L.translateFailed(err.message || String(err)));
        }
    });
    nameInput.insertAdjacentElement('afterend', line);
}

// 프롬프트 매니저 목록의 이름 아래에 번역된 제목을 붙인다. 바뀐 줄만 건드린다.
export function applyTranslatedNamesToList() {
    const show = isNameTranslationEnabled() && getFeatureSettings().showTranslatedNamesInList !== false;
    for (const row of document.querySelectorAll('#completion_prompt_manager_list li[data-pm-identifier]')) {
        const cell = row.querySelector('.completion_prompt_manager_prompt_name');
        if (!cell) continue;
        const entry = show ? getStoredTranslation(row.dataset.pmIdentifier) : null;
        const text = entry?.name === cell.dataset.pmName && isDistinctName(entry.translatedName, entry.name) ? entry.translatedName : '';
        const existing = cell.querySelector('.custom_preset_list_translated_name');
        if (!text) {
            existing?.parentElement?.classList.remove('custom_preset_has_translated_name');
            existing?.remove();
        } else if (!existing) {
            // 이름 글자 안에 넣어야 아이콘이 아니라 이름 시작 위치에 맞춰진다
            const nameElement = cell.querySelector(':scope > a.prompt-manager-inspect-action, :scope > span[title]:not(.fa-solid)') ?? cell;
            const line = document.createElement('small');
            line.className = 'custom_preset_list_translated_name';
            line.textContent = text;
            nameElement.classList.add('custom_preset_has_translated_name');
            nameElement.appendChild(line);
        } else if (existing.textContent !== text) {
            existing.textContent = text;
        }
    }
}

async function translatePromptContent(promptId, content) {
    const blocker = getTranslationBlocker();
    if (blocker) {
        toastr.warning(blocker);
        return null;
    }
    if (!(content || '').trim()) {
        toastr.warning(L.translateEmpty);
        return null;
    }

    // 번역이 끝나기 전에 프리셋을 바꿔도 시작한 프리셋에 저장한다
    const presetName = getActivePresetName();
    try {
        const entry = await translatePromptEntry({ name: getPopupPromptName(), content });
        await saveTranslations({ [promptId]: entry }, { presetName });
        toastr.success(L.translateSuccess);
        return entry.translated;
    } catch (err) {
        console.error('[CustomPreset] Translation failed:', err);
        toastr.error(L.translateFailed(err.message || String(err)));
        return null;
    }
}

// 저장 직전에 부른다. 번역이 있던 프롬프트의 본문이 바뀌면 뒤에서 다시 번역한다.
export function retranslateAfterSave(promptId) {
    const settings = getFeatureSettings();
    if (!settings.showTranslateFeature || !settings.autoTranslateOnSave) return;
    const textarea = document.getElementById('completion_prompt_manager_popup_entry_form_prompt');
    const entry = getStoredTranslation(promptId);
    const content = textarea?.value ?? '';
    const source = { name: getPopupPromptName(), content };
    if (!entry || textarea?.disabled || !content.trim() || !needsTranslation(entry, source, isNameTranslationEnabled())) return;
    if (getTranslationBlocker()) return;
    const presetName = getActivePresetName();
    translatePromptEntry(source, entry)
        .then(next => saveTranslations({ [promptId]: next }, { presetName }))
        .catch(err => {
            console.error('[CustomPreset] Auto translation failed:', err);
            toastr.error(L.translateFailed(err.message || String(err)));
        });
}

// 손으로 고친 번역문을 저장한다. 원문 기록은 그대로 둔다.
async function saveEditedTranslation(promptId, text) {
    const entry = getStoredTranslation(promptId);
    const translated = (text || '').trim();
    if (!entry || !translated || translated === entry.translated) return false;
    try {
        await saveTranslations({ [promptId]: { ...entry, translated, editedAt: Date.now() } });
        toastr.success(L.translationEdited);
        return true;
    } catch (err) {
        console.error('[CustomPreset] Translation edit failed:', err);
        toastr.error(L.translateFailed(err.message || String(err)));
        return false;
    }
}

// 원문 아래에 번역을 같이 보여준다 (보기 방식이 '원문 아래'일 때만)
function renderInlineTranslation(promptId) {
    document.getElementById('custom_preset_translation_inline')?.remove();
    const settings = getFeatureSettings();
    if (!settings.showTranslateFeature || settings.translationViewMode !== 'inline') return;
    const textarea = document.getElementById('completion_prompt_manager_popup_entry_form_prompt');
    const entry = promptId ? getStoredTranslation(promptId) : null;
    if (!textarea || !entry) return;

    const block = document.createElement('div');
    block.id = 'custom_preset_translation_inline';
    block.className = 'custom_preset_translation_inline';

    const label = document.createElement('div');
    label.className = 'custom_preset_translation_inline_label';
    label.textContent = L.translationInlineLabel;
    block.appendChild(label);

    if (!isTranslationCurrent(entry, textarea.value)) {
        const stale = document.createElement('div');
        stale.className = 'custom_preset_translation_inline_stale';
        stale.textContent = L.translationStale;
        block.appendChild(stale);
    }

    const body = document.createElement('textarea');
    body.className = 'text_pole custom_preset_translation_inline_body';
    body.value = entry.translated;
    // 칸을 벗어날 때 고친 번역을 저장한다
    body.addEventListener('change', () => saveEditedTranslation(promptId, body.value));
    block.appendChild(body);

    textarea.insertAdjacentElement('afterend', block);
}

function showTranslationModal(promptId, promptName) {
    const entry = getStoredTranslation(promptId);
    if (!entry) return;

    const removeModal = () => {
        overlay.remove();
        frame.remove();
    };

    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay';

    // 그림자는 바깥 틀에, 스크롤은 안쪽에 둔다
    const frame = document.createElement('div');
    frame.className = 'custom_preset_position_modal custom_preset_compare_modal';
    const modal = document.createElement('div');
    modal.className = 'custom_preset_modal_scroll';
    frame.appendChild(modal);

    const title = document.createElement('h3');
    title.textContent = `${L.translateModalTitle}: ${promptName || ''}`;
    title.style.marginBottom = '10px';

    const originalLabel = document.createElement('label');
    originalLabel.textContent = L.translateOriginal;
    originalLabel.style.fontWeight = '600';
    originalLabel.style.marginBottom = '4px';
    originalLabel.style.display = 'block';

    const originalArea = document.createElement('textarea');
    originalArea.className = 'text_pole custom_preset_compare_textarea';
    originalArea.value = entry.original || '';
    originalArea.readOnly = true;
    originalArea.style.opacity = '0.8';

    const translatedLabel = document.createElement('label');
    translatedLabel.textContent = L.translateTranslated;
    translatedLabel.style.fontWeight = '600';
    translatedLabel.style.marginTop = '14px';
    translatedLabel.style.marginBottom = '4px';
    translatedLabel.style.display = 'block';

    const translatedArea = document.createElement('textarea');
    translatedArea.className = 'text_pole custom_preset_compare_textarea';
    translatedArea.value = entry.translated || '';

    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex';
    btnRow.style.gap = '8px';
    btnRow.style.justifyContent = 'flex-end';
    btnRow.style.marginTop = '10px';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'menu_button';
    closeBtn.textContent = L.cancel;
    closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });

    const saveEditBtn = document.createElement('button');
    saveEditBtn.type = 'button';
    saveEditBtn.className = 'menu_button';
    saveEditBtn.textContent = L.translationEditSave;
    saveEditBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        saveEditBtn.disabled = true;
        await saveEditedTranslation(promptId, translatedArea.value);
        saveEditBtn.disabled = false;
    });

    btnRow.appendChild(saveEditBtn);
    btnRow.appendChild(closeBtn);

    modal.appendChild(title);
    modal.appendChild(originalLabel);
    modal.appendChild(originalArea);
    modal.appendChild(translatedLabel);
    modal.appendChild(translatedArea);
    modal.appendChild(btnRow);

    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', () => removeModal());

    document.body.appendChild(overlay);
    document.body.appendChild(frame);

    requestAnimationFrame(() => {
        const modalHeight = frame.offsetHeight;
        const modalWidth = frame.offsetWidth;
        const viewH = window.innerHeight;
        const viewW = window.innerWidth;
        frame.style.top = Math.max(10, (viewH - modalHeight) / 2) + 'px';
        frame.style.left = Math.max(10, (viewW - modalWidth) / 2) + 'px';
    });
}

// 본문 줄 오른쪽에 번역·백업 버튼을 한 덩어리로 모아 두는 자리
export function getPromptToolsContainer(flexRow) {
    let tools = document.getElementById('custom_preset_prompt_tools');
    if (!tools || tools.parentElement !== flexRow) {
        tools?.remove();
        tools = document.createElement('span');
        tools.id = 'custom_preset_prompt_tools';
        flexRow.appendChild(tools);
    }
    return tools;
}

export function ensureTranslateButtonInPopup() {
    const editPopup = document.getElementById('completion_prompt_manager_popup_edit');
    if (!editPopup) return;
    const promptLabel = editPopup.querySelector('label[for="completion_prompt_manager_popup_entry_form_prompt"]');
    if (!promptLabel) return;

    const labelContainer = promptLabel.closest('.flex1');
    if (!labelContainer) return;

    // Use the parent flex-container so buttons sit on the far right
    const flexRow = labelContainer.parentElement;
    if (!flexRow) return;

    // Remove existing buttons to refresh state
    const existing = document.getElementById('custom_preset_translate_btn_group');
    if (existing) existing.remove();

    const saveBtn = document.getElementById('completion_prompt_manager_popup_entry_form_save');
    const promptId = saveBtn?.dataset?.pmPrompt;
    if (!getFeatureSettings().showTranslateFeature || !promptId) {
        renderInlineTranslation(null);
        renderNameTranslation(null);
        return;
    }

    const btnGroup = document.createElement('span');
    btnGroup.id = 'custom_preset_translate_btn_group';
    btnGroup.className = 'custom_preset_translate_btn_group';

    const renderButtons = () => {
        btnGroup.innerHTML = '';
        renderInlineTranslation(promptId);
        renderNameTranslation(promptId);
        const current = getStoredTranslation(promptId);

        if (!current) {
            const translateBtn = document.createElement('button');
            translateBtn.type = 'button';
            translateBtn.className = 'menu_button custom_preset_translate_btn';
            translateBtn.title = L.translate;
            translateBtn.innerHTML = `<i class="fa-solid fa-language"></i>`;
            translateBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const textarea = document.getElementById('completion_prompt_manager_popup_entry_form_prompt');
                const content = textarea?.value || '';
                translateBtn.disabled = true;
                translateBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
                const result = await translatePromptContent(promptId, content);
                if (result) {
                    renderButtons();
                } else {
                    translateBtn.disabled = false;
                    translateBtn.innerHTML = `<i class="fa-solid fa-language"></i>`;
                }
            });
            btnGroup.appendChild(translateBtn);
        } else {
            const promptName = (document.getElementById('completion_prompt_manager_popup_entry_form_name')?.value || '').trim();

            const viewBtn = document.createElement('button');
            viewBtn.type = 'button';
            viewBtn.className = 'menu_button custom_preset_translate_btn';
            viewBtn.title = L.viewTranslation;
            viewBtn.innerHTML = `<i class="fa-solid fa-book-open"></i>`;
            viewBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                showTranslationModal(promptId, promptName);
            });

            const retranslateBtn = document.createElement('button');
            retranslateBtn.type = 'button';
            retranslateBtn.className = 'menu_button custom_preset_translate_btn';
            retranslateBtn.title = L.retranslate;
            retranslateBtn.innerHTML = `<i class="fa-solid fa-rotate"></i>`;
            retranslateBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const textarea = document.getElementById('completion_prompt_manager_popup_entry_form_prompt');
                const content = textarea?.value || '';
                retranslateBtn.disabled = true;
                viewBtn.disabled = true;
                retranslateBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
                await translatePromptContent(promptId, content);
                renderButtons();
            });

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'menu_button custom_preset_translate_btn custom_preset_translate_delete_btn';
            deleteBtn.title = L.deleteTranslation;
            deleteBtn.innerHTML = `<i class="fa-solid fa-trash"></i>`;
            deleteBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!confirm(L.deleteTranslationConfirm)) return;
                deleteBtn.disabled = true;
                try {
                    await deleteStoredTranslation(promptId);
                } catch (error) {
                    console.error('[CustomPreset] Translation delete failed:', error);
                    toastr.error(L.translateFailed(error.message || String(error)));
                    deleteBtn.disabled = false;
                    return;
                }
                toastr.success(L.translationDeleted);
                renderButtons();
            });

            // 원문 아래에 번역이 보이는 방식에서는 따로 창으로 여는 버튼이 필요 없다
            if (getFeatureSettings().translationViewMode !== 'inline') btnGroup.appendChild(viewBtn);
            btnGroup.appendChild(retranslateBtn);
            btnGroup.appendChild(deleteBtn);
        }
    };

    renderButtons();
    getPromptToolsContainer(flexRow).prepend(btnGroup);
}
