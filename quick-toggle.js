// 빠른 프롬프트 토글 + 토글 그룹.
// 입력창 위에 버튼을 띄워 프롬프트를 바로 켜고 끈다.
// 그룹 설정은 프리셋 안에 저장되므로 프리셋을 공유하면 같이 따라간다.
import { promptManager } from '../../../openai.js';
import { GLOBAL_PROMPT_CHARACTER_ID, QUICK_TOGGLE_ENABLED_KEY, QUICK_TOGGLE_FOLDER_SEPARATOR, QUICK_TOGGLE_GROUP_SEPARATOR, QUICK_TOGGLE_NAME_KEY, QUICK_TOGGLE_SET_SEPARATOR } from './constants.js';
import { showPresetSnapshotModal } from './preset-snapshot.js';
import { getActivePresetName, getActivePromptManagerPreset, getOrderedPrompts, getPresetByName, getPresetNames } from './preset-utils.js';
import { getFeatureSettings, saveFeatureSettings } from './settings-store.js';
import { matchesSearch, saveActivePreset } from './shared.js';
import { getTogglePresetsStorage, importTogglePresets, mapTogglePresetsForMove } from './toggle-preset.js';
import { reportToggleStorageError } from './toggle-storage.js';
import { createBatchTranslateButton } from './translate-batch.js';
import { L } from './translations.js';

let quickToggleButtonListenerAttached = false;

export function isQuickToggleFeatureEnabled() {
    return getFeatureSettings().showQuickPromptToggleFeature !== false;
}

function isQuickToggleCollapseFeatureEnabled() {
    return getFeatureSettings().showQuickPromptToggleCollapseFeature !== false;
}

export function isQuickToggleGroupFeatureEnabled() {
    return isQuickToggleFeatureEnabled() && getFeatureSettings().showQuickToggleGroupFeature === true;
}

function isQuickToggleBarCollapsed() {
    return getFeatureSettings().quickPromptToggleBarCollapsed === true;
}

function setQuickToggleBarCollapsed(collapsed) {
    const settings = getFeatureSettings();
    settings.quickPromptToggleBarCollapsed = !!collapsed;
    saveFeatureSettings();
}

export function ensureQuickTogglePopupControls() {
    const orderBlock = document.getElementById('completion_prompt_manager_order_block');
    if (!orderBlock || document.getElementById('custom_preset_quick_toggle_block')) return;

    const baseRow = orderBlock.parentElement;
    if (!baseRow) return;

    const quickRow = document.createElement('div');
    quickRow.id = 'custom_preset_quick_toggle_row_container';
    quickRow.className = 'flex-container flexFlowColumn gap10px';

    const quickBlock = document.createElement('div');
    quickBlock.id = 'custom_preset_quick_toggle_block';
    quickBlock.className = 'completion_prompt_manager_popup_entry_form_control flex1';

    const title = document.createElement('label');
    title.textContent = L.quickPromptToggle;
    title.style.display = 'block';
    title.style.marginBottom = '5px';

    const row = document.createElement('div');
    row.className = 'custom_preset_quick_toggle_row';

    const nameInput = document.createElement('input');
    nameInput.id = 'custom_preset_quick_toggle_name';
    nameInput.className = 'text_pole';
    nameInput.type = 'text';
    nameInput.placeholder = L.toggleButtonName;

    const enableLabel = document.createElement('label');
    enableLabel.className = 'checkbox_label custom_preset_quick_toggle_checkbox';
    enableLabel.title = L.checkToShowToggle;

    const enableCheckbox = document.createElement('input');
    enableCheckbox.id = 'custom_preset_quick_toggle_enabled';
    enableCheckbox.type = 'checkbox';

    const enableText = document.createElement('span');
    enableText.textContent = L.use;

    enableLabel.appendChild(enableCheckbox);
    enableLabel.appendChild(enableText);
    row.appendChild(nameInput);
    row.appendChild(enableLabel);

    const quickHint = document.createElement('small');
    quickHint.id = 'custom_preset_quick_toggle_hint';
    quickHint.className = 'notes';
    quickHint.textContent = L.toggleButtonNameHint;
    quickHint.style.opacity = '0.6';
    quickHint.style.marginTop = '3px';
    quickHint.style.display = 'block';

    // 고급 문법 설명은 길다. 펼쳐두면 그만큼 프롬프트 입력칸이 밀려 올라가므로 접어둔다.
    const quickHintAdvanced = document.createElement('details');
    quickHintAdvanced.id = 'custom_preset_quick_toggle_hint_advanced';
    quickHintAdvanced.className = 'custom_preset_hint_details';

    const quickHintSummary = document.createElement('summary');
    quickHintSummary.textContent = L.toggleButtonNameHintAdvancedLabel;

    const quickHintBody = document.createElement('div');
    quickHintBody.className = 'custom_preset_hint_details_body';
    quickHintBody.textContent = L.toggleButtonNameHintAdvanced;

    quickHintAdvanced.appendChild(quickHintSummary);
    quickHintAdvanced.appendChild(quickHintBody);

    quickBlock.appendChild(title);
    quickBlock.appendChild(row);
    quickBlock.appendChild(quickHint);
    quickBlock.appendChild(quickHintAdvanced);

    // Position select block
    const positionBlock = document.createElement('div');
    positionBlock.id = 'custom_preset_position_block';
    positionBlock.className = 'completion_prompt_manager_popup_entry_form_control flex1';

    const positionTitle = document.createElement('label');
    positionTitle.textContent = L.promptPosition;
    positionTitle.style.display = 'block';
    positionTitle.style.marginBottom = '5px';

    const positionSelect = document.createElement('select');
    positionSelect.id = 'custom_preset_position_select';
    positionSelect.className = 'text_pole';

    const positionHint = document.createElement('small');
    positionHint.className = 'notes';
    positionHint.textContent = L.promptPositionHint;
    positionHint.style.opacity = '0.6';
    positionHint.style.marginBottom = '3px';

    positionBlock.appendChild(positionTitle);
    positionBlock.appendChild(positionHint);
    positionBlock.appendChild(positionSelect);

    quickRow.appendChild(positionBlock);
    quickRow.appendChild(quickBlock);
    baseRow.insertAdjacentElement('afterend', quickRow);

}

export function readQuickToggleForm() {
    const nameInput = document.getElementById('custom_preset_quick_toggle_name');
    const enabledInput = document.getElementById('custom_preset_quick_toggle_enabled');
    return {
        name: (nameInput?.value || '').trim(),
        enabled: !!enabledInput?.checked,
    };
}

export function applyQuickToggleDataToPrompt(promptId, quickData) {
    const prompt = promptManager?.getPromptById?.(promptId);
    if (!prompt) return;
    // 쉼표 다중 입력을 정규화해서 저장한다. ("약 ,중,,강" → "약, 중, 강")
    prompt[QUICK_TOGGLE_NAME_KEY] = formatQuickToggleNames(parseQuickToggleNames(quickData.name));
    prompt[QUICK_TOGGLE_ENABLED_KEY] = !!quickData.enabled;
    promptManager.saveServiceSettings?.();
    renderQuickToggleButtons();
}

/**
 * 토글 이름 필드를 그룹 이름 목록으로 파싱한다.
 * "약, 중, 강" → ['약', '중', '강'] (공백 정리 + 중복 제거, 입력 순서 유지)
 * 값이 하나뿐이면 예전과 똑같이 동작하므로 기존 데이터와 그대로 호환된다.
 * @param {string} rawValue
 * @returns {string[]}
 */
function parseQuickToggleNames(rawValue) {
    if (!rawValue) return [];
    const seen = new Set();
    const names = [];
    for (const part of String(rawValue).split(QUICK_TOGGLE_GROUP_SEPARATOR)) {
        const name = part.trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        names.push(name);
    }
    return names;
}

/**
 * 그룹 이름 목록을 프롬프트에 저장할 문자열로 되돌린다.
 * @param {string[]} names
 * @returns {string}
 */
function formatQuickToggleNames(names) {
    return names.join(`${QUICK_TOGGLE_GROUP_SEPARATOR} `);
}

/**
 * 프롬프트가 속한 그룹 이름 목록 (토글 사용 체크가 꺼져 있으면 빈 배열)
 * @param {object} prompt
 * @returns {string[]}
 */
function getPromptQuickToggleNames(prompt) {
    if (!prompt || !prompt[QUICK_TOGGLE_ENABLED_KEY]) return [];
    return parseQuickToggleNames(prompt[QUICK_TOGGLE_NAME_KEY]);
}

// 그룹 이름 앞에 붙일 수 있는 접두사 두 가지. 둘은 서로 다른 것을 정하므로 같이 붙일 수 있다.
// set    "강도::약"   켤 때 같은 태그의 형제를 끌지 (버튼의 동작)
// folder "연출>>조명" 바에 그대로 나올지, 버튼 하나에 접힐지 (버튼의 위치)
const CONTAINER_SEPARATORS = [
    { type: 'set', field: 'setName', separator: QUICK_TOGGLE_SET_SEPARATOR },
    { type: 'folder', field: 'folderName', separator: QUICK_TOGGLE_FOLDER_SEPARATOR },
];

/**
 * 그룹 이름을 접두사와 표시용 이름으로 나눈다.
 * "강도::약"        → { setName: '강도', folderName: '',     label: '약' }
 * "연출>>조명"      → { setName: '',     folderName: '연출', label: '조명' }
 * "연출>>강도::약"  → { setName: '강도', folderName: '연출', label: '약' }
 * "약"              → { setName: '',     folderName: '',     label: '약' }
 * 접두사 순서는 강제하지 않는다. 손으로 "강도::연출>>약"이라고 적어도 같게 읽힌다.
 * @param {string} fullName
 * @returns {{setName: string, folderName: string, label: string}}
 */
function parseGroupKey(fullName) {
    const parsed = { setName: '', folderName: '', label: String(fullName || '').trim() };

    // 앞에서부터 접두사를 하나씩 벗겨낸다. 같은 종류를 두 번 벗기지는 않는다.
    for (let round = 0; round < CONTAINER_SEPARATORS.length; round++) {
        let found = null;
        for (const entry of CONTAINER_SEPARATORS) {
            if (parsed[entry.field]) continue;
            const index = parsed.label.indexOf(entry.separator);
            if (index <= 0) continue;
            if (!found || index < found.index) found = { entry, index };
        }
        if (!found) break;

        const name = parsed.label.slice(0, found.index).trim();
        const rest = parsed.label.slice(found.index + found.entry.separator.length).trim();
        // 어느 한쪽이 비면 접두사로 보지 않고 남은 문자열을 이름 그대로 쓴다.
        if (!name || !rest) break;

        parsed[found.entry.field] = name;
        parsed.label = rest;
    }

    return parsed;
}

/**
 * 접두사와 표시 이름을 그룹 이름 하나로 합친다. 항상 "폴더>>태그::이름" 순서로 적는다.
 * @param {{setName?: string, folderName?: string, label: string}} parts
 * @returns {string}
 */
function buildGroupKey(parts) {
    let key = parts.label;
    if (parts.setName) key = `${parts.setName}${QUICK_TOGGLE_SET_SEPARATOR}${key}`;
    if (parts.folderName) key = `${parts.folderName}${QUICK_TOGGLE_FOLDER_SEPARATOR}${key}`;
    return key;
}

function getLinkedQuickToggleGroups(preset) {
    if (!preset) return [];

    // 한 프롬프트가 여러 그룹에 동시에 속할 수 있다.
    // (예: 공용 프롬프트 1·2번을 약/중/강 세 그룹에 모두 넣는 구성)
    // 버튼 순서는 그룹의 첫 멤버가 prompt_order에 등장하는 순서를 따른다.
    const groups = new Map();
    for (const { prompt, isLinked, isEnabled } of getOrderedPrompts(preset)) {
        if (!isLinked) continue;
        for (const name of getPromptQuickToggleNames(prompt)) {
            if (!groups.has(name)) {
                groups.set(name, { name, prompts: [], identifiers: [], enabledCount: 0 });
            }
            const group = groups.get(name);
            group.prompts.push(prompt);
            group.identifiers.push(prompt.identifier);
            if (isEnabled) group.enabledCount += 1;
        }
    }

    // 멤버가 그룹 간에 겹치므로 "하나라도 켜짐"으로는 상태를 판단할 수 없다.
    // 공용 프롬프트만 켜져 있는 경우를 'partial'로 따로 구분한다.
    return Array.from(groups.values()).map(group => ({
        ...group,
        ...parseGroupKey(group.name),
        state: group.enabledCount === 0
            ? 'off'
            : group.enabledCount === group.identifiers.length ? 'on' : 'partial',
    }));
}

/**
 * 지금 완전히 켜져 있는 다른 그룹이 계속 쓰고 있어서 꺼서는 안 되는 프롬프트를 모은다.
 * 그룹끼리 프롬프트를 공유할 때, 한 그룹을 껐다고 다른 켜진 그룹까지 무너지는 것을 막는다.
 * @param {object} group - 지금 조작 중인 그룹
 * @param {object[]} allGroups
 * @param {boolean} ignoreSameSet - 같은 태그끼리 전환하는 중이면 같은 태그 그룹은 보호하지 않는다 (끄는 게 목적이므로)
 * @returns {{held: Set<string>, holders: string[]}} 보호할 identifier와 그 이유가 된 그룹 이름
 */
function getHeldIdentifiers(group, allGroups, ignoreSameSet = false) {
    const held = new Set();
    const holders = [];
    const own = new Set(group.identifiers);

    for (const other of allGroups) {
        if (other.name === group.name || other.state !== 'on') continue;
        if (ignoreSameSet && other.setName && other.setName === group.setName) continue;

        let overlaps = false;
        for (const identifier of other.identifiers) {
            held.add(identifier);
            if (own.has(identifier)) overlaps = true;
        }
        if (overlaps) holders.push(other.label);
    }

    return { held, holders };
}

/**
 * 그룹 버튼을 눌렀을 때의 on/off 처리
 * @param {object} preset
 * @param {object} group - getLinkedQuickToggleGroups()가 만든 그룹
 * @param {object[]} allGroups - 공유 프롬프트/태그 처리를 위한 전체 그룹 목록
 */
function toggleQuickToggleGroup(preset, group, allGroups = []) {
    const promptOrderEntry = preset?.prompt_order?.find(entry => entry.character_id === GLOBAL_PROMPT_CHARACTER_ID);
    if (!promptOrderEntry?.order) return;

    const own = new Set(group.identifiers);
    const targets = promptOrderEntry.order.filter(item => own.has(item.identifier));
    if (targets.length === 0) return;

    // 전부 켜져 있을 때만 끄고, 일부만 켜졌거나 전부 꺼져 있으면 켠다.
    const allEnabled = targets.every(item => !!item.enabled);

    if (allEnabled) {
        // 끄기: 아직 켜져 있는 다른 그룹이 쓰는 프롬프트는 남긴다.
        // (test1={a,b,c}와 test2={a,b,d}가 둘 다 켜진 상태에서 test1만 끄면 c만 꺼지고 test2는 유지)
        const { held, holders } = getHeldIdentifiers(group, allGroups);
        const turnOff = targets.filter(item => !held.has(item.identifier));

        if (turnOff.length === 0) {
            // 이 그룹의 프롬프트를 전부 다른 켜진 그룹이 쓰고 있어서 끌 것이 없다.
            toastr.info(L.toggleGroupHeldByOthers(holders.join(', ')));
            return;
        }
        turnOff.forEach(item => { item.enabled = false; });
    } else {
        if (group.setName) {
            // 같은 태그를 가진 다른 그룹은 끈다.
            // 단, 이 그룹과 공유하는 프롬프트와, 세트 밖에서 켜져 있는 그룹이 쓰는 프롬프트는 남긴다.
            const { held } = getHeldIdentifiers(group, allGroups, true);
            const turnOff = new Set();
            for (const other of allGroups) {
                if (other.setName !== group.setName || other.name === group.name) continue;
                for (const identifier of other.identifiers) {
                    if (!own.has(identifier) && !held.has(identifier)) turnOff.add(identifier);
                }
            }
            promptOrderEntry.order.forEach(item => {
                if (turnOff.has(item.identifier)) item.enabled = false;
            });
        }
        targets.forEach(item => { item.enabled = true; });
    }

    promptManager?.saveServiceSettings?.();
    promptManager?.render?.();
}

// ========== Quick Toggle Group Manager ==========

/**
 * 현재 프리셋의 그룹 구성을 읽어온다.
 * @param {object} preset
 * @returns {Map<string, Set<string>>} 그룹 이름 → 멤버 identifier 집합
 */
function buildQuickToggleGroupModel(preset) {
    const model = new Map();
    for (const { prompt } of getOrderedPrompts(preset)) {
        for (const name of getPromptQuickToggleNames(prompt)) {
            if (!model.has(name)) model.set(name, new Set());
            model.get(name).add(prompt.identifier);
        }
    }
    return model;
}

/**
 * 모델에서 특정 프롬프트가 속한 그룹 이름 목록 (모델의 그룹 순서 유지)
 * @param {Map<string, Set<string>>} model
 * @param {string} identifier
 * @returns {string[]}
 */
function getMembershipFromModel(model, identifier) {
    const names = [];
    for (const [name, members] of model) {
        if (members.has(identifier)) names.push(name);
    }
    return names;
}

/**
 * 편집한 그룹 구성을 프롬프트에 다시 써넣는다.
 * 소속이 실제로 바뀐 프롬프트만 건드린다. 관리창에서 손대지 않았고
 * "이름은 있지만 사용 안 함" 상태인 프롬프트의 이름이 지워지는 것을 막기 위함.
 * @returns {number} 변경된 프롬프트 수
 */
function applyQuickToggleGroupModel(preset, initialModel, nextModel) {
    let changed = 0;
    for (const { prompt } of getOrderedPrompts(preset)) {
        const before = getMembershipFromModel(initialModel, prompt.identifier);
        const after = getMembershipFromModel(nextModel, prompt.identifier);
        if (before.join(',') === after.join(',')) continue;

        prompt[QUICK_TOGGLE_NAME_KEY] = formatQuickToggleNames(after);
        prompt[QUICK_TOGGLE_ENABLED_KEY] = after.length > 0;
        changed += 1;
    }
    if (changed === 0) return 0;

    promptManager?.saveServiceSettings?.();
    promptManager?.render?.();
    renderQuickToggleButtons();
    return changed;
}

/**
 * 그룹 이름/묶음 이름에 쓸 수 없는 문자 검사.
 * 쉼표는 그룹 구분자, "::"는 세트 구분자, ">>"는 폴더 구분자라 이름 안에 들어갈 수 없다.
 * @returns {boolean} 사용 가능하면 true
 */
function isValidGroupNamePart(name) {
    if (name.includes(QUICK_TOGGLE_GROUP_SEPARATOR)) {
        toastr.warning(L.toggleGroupNameComma);
        return false;
    }
    if (name.includes(QUICK_TOGGLE_SET_SEPARATOR)) {
        toastr.warning(L.toggleGroupNameSeparator);
        return false;
    }
    if (name.includes(QUICK_TOGGLE_FOLDER_SEPARATOR)) {
        toastr.warning(L.toggleGroupNameFolderSeparator);
        return false;
    }
    return true;
}

/**
 * 새 그룹 키를 만들고 중복을 검사한다.
 * @param {{setName?: string, folderName?: string, label: string}} parts
 * @param {Map<string, Set<string>>} model
 * @param {string} previousKey
 * @returns {string} 그룹 키 (실패 시 빈 문자열)
 */
function makeGroupKey(parts, model, previousKey = '') {
    const label = String(parts.label || '').trim();
    if (!label || !isValidGroupNamePart(label)) return '';

    const key = buildGroupKey({ ...parts, label });
    if (key !== previousKey && model.has(key)) {
        toastr.warning(L.toggleGroupNameExists);
        return '';
    }
    return key;
}

/**
 * Map의 키 하나를 순서 그대로 유지하며 바꾼다. (버튼 순서 보존)
 * @param {Map<string, Set<string>>} model
 */
function renameGroupKeyInPlace(model, oldKey, newKey) {
    const renamed = new Map();
    for (const [key, members] of model) {
        renamed.set(key === oldKey ? newKey : key, members);
    }
    model.clear();
    for (const [key, members] of renamed) model.set(key, members);
}

/**
 * 폴더/태그 이름을 고르는 작은 창.
 * 이미 쓰고 있는 이름을 눌러 고르게 해서, 타자 오타로 같은 묶음이 둘로 갈라지는 것을 막는다.
 * @param {{title: string, desc: string, noneLabel: string, names: string[], current: string, onPick: (name: string) => void}} options
 */
function showQuickToggleNamePickerModal(options) {
    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay custom_preset_name_picker_overlay';

    const modal = document.createElement('div');
    modal.className = 'custom_preset_position_modal custom_preset_name_picker_modal';

    // 다른 모달과 같은 방식으로 JS가 위치를 잡는다. 키보드가 올라올 때 좌우로 흔들리지 않게 가로는 한 번만 계산한다.
    let lastViewWidth = -1;
    const positionModal = () => {
        modal.style.top = Math.max(10, (window.innerHeight - modal.offsetHeight) / 2) + 'px';
        const viewWidth = window.innerWidth;
        if (viewWidth === lastViewWidth) return;
        lastViewWidth = viewWidth;
        modal.style.left = Math.max(10, (viewWidth - modal.offsetWidth) / 2) + 'px';
    };

    const removeModal = () => {
        window.removeEventListener('resize', positionModal);
        window.visualViewport?.removeEventListener('resize', positionModal);
        overlay.remove();
        modal.remove();
    };

    const pick = (name) => {
        removeModal();
        options.onPick(name);
    };

    const title = document.createElement('h3');
    title.textContent = options.title;
    title.style.marginBottom = '8px';

    const desc = document.createElement('p');
    desc.textContent = options.desc;
    desc.style.marginBottom = '10px';
    desc.style.opacity = '0.7';
    desc.style.fontSize = '0.9em';

    const list = document.createElement('div');
    list.className = 'custom_preset_name_picker_list';

    const addRow = (label, value, isNone) => {
        const row = document.createElement('div');
        row.className = 'custom_preset_name_picker_row';
        if (isNone) row.classList.add('is_none');

        const text = document.createElement('span');
        text.className = 'custom_preset_name_picker_row_name';
        text.textContent = label;
        row.appendChild(text);

        if (value === options.current) {
            row.classList.add('selected');
            const check = document.createElement('i');
            check.className = 'fa-solid fa-check';
            row.appendChild(check);
        }

        row.addEventListener('click', (e) => {
            e.stopPropagation();
            pick(value);
        });
        list.appendChild(row);
    };

    addRow(options.noneLabel, '', true);
    for (const name of options.names) addRow(name, name, false);

    if (options.names.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'custom_preset_empty_message';
        empty.textContent = L.toggleGroupPickEmpty;
        list.appendChild(empty);
    }

    const newRow = document.createElement('div');
    newRow.className = 'custom_preset_name_picker_new';

    const input = document.createElement('input');
    input.className = 'text_pole';
    input.type = 'text';
    input.placeholder = L.toggleGroupPickNewPlaceholder;

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'menu_button';
    addBtn.textContent = L.toggleGroupPickAdd;

    const submitNew = () => {
        const typed = input.value.trim();
        if (!typed || !isValidGroupNamePart(typed)) return;
        // 대소문자는 구분한다. "Staging"과 "staging"은 서로 다른 이름으로 둔다.
        pick(typed);
    };

    addBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        submitNew();
    });
    input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        submitNew();
    });

    newRow.appendChild(input);
    newRow.appendChild(addBtn);

    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_group_footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'menu_button';
    cancelBtn.textContent = L.cancel;
    cancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });
    btnRow.appendChild(cancelBtn);

    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(list);
    modal.appendChild(newRow);
    modal.appendChild(btnRow);

    // 아래에 깔린 그룹 관리창의 바깥클릭 처리로 이벤트가 새지 않게 막는다.
    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', () => removeModal());

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    requestAnimationFrame(positionModal);
    window.addEventListener('resize', positionModal);
    window.visualViewport?.addEventListener('resize', positionModal);
}

/**
 * 입력한 토글 이름을 모델의 그룹 키로 바꾼다.
 * 태그/폴더가 붙은 기존 그룹과 이름(라벨)이 같으면 그 그룹으로 들어간다. (같은 이름 = 같은 버튼)
 * @param {Map<string, Set<string>>} model
 * @param {string} label
 * @returns {string}
 */
function resolveToggleKey(model, label) {
    if (model.has(label)) return label;
    const matches = Array.from(model.keys()).filter(key => parseGroupKey(key).label === label);
    return matches.length === 1 ? matches[0] : label;
}

/**
 * 고른 프롬프트를 각자 지정한 이름의 토글에 넣는다. 이미 그 토글에 들어 있으면 건너뛴다.
 * @param {Map<string, Set<string>>} model
 * @param {{identifier: string, label: string}[]} picks
 * @returns {string[]} 프롬프트가 새로 들어간 그룹 키 (중복 없음)
 */
function addNamedToggles(model, picks) {
    const touched = [];
    for (const { identifier, label } of picks) {
        const key = resolveToggleKey(model, label);
        if (!model.has(key)) model.set(key, new Set());
        const members = model.get(key);
        if (members.has(identifier)) continue;
        members.add(identifier);
        if (!touched.includes(key)) touched.push(key);
    }
    return touched;
}

/**
 * 프롬프트 여러 개를 체크하고 각각 토글 이름을 적어 한 번에 넣는 창. 결과는 토글 관리창의 편집 모델에만 들어간다.
 * @param {{prompts: object[], model: Map<string, Set<string>>, onDone: (touched: string[]) => void}} options
 */
function showBulkIndividualToggleModal({ prompts, model, onDone }) {
    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay custom_preset_name_picker_overlay';

    const modal = document.createElement('div');
    modal.className = 'custom_preset_position_modal custom_preset_name_picker_modal custom_preset_bulk_toggle_modal';

    let lastViewWidth = -1;
    const positionModal = () => {
        modal.style.top = Math.max(10, (window.innerHeight - modal.offsetHeight) / 2) + 'px';
        const viewWidth = window.innerWidth;
        if (viewWidth === lastViewWidth) return;
        lastViewWidth = viewWidth;
        modal.style.left = Math.max(10, (viewWidth - modal.offsetWidth) / 2) + 'px';
    };

    const removeModal = () => {
        window.removeEventListener('resize', positionModal);
        window.visualViewport?.removeEventListener('resize', positionModal);
        overlay.remove();
        modal.remove();
    };

    /** @type {Map<string, string>} identifier → 입력한 토글 이름 */
    const selected = new Map();
    let keyword = '';

    const title = document.createElement('h3');
    title.textContent = L.toggleBulkTitle;
    title.style.marginBottom = '8px';

    const desc = document.createElement('p');
    desc.textContent = L.toggleBulkDesc;
    desc.style.marginBottom = '10px';
    desc.style.opacity = '0.7';
    desc.style.fontSize = '0.9em';

    const search = document.createElement('input');
    search.className = 'text_pole';
    search.type = 'text';
    search.placeholder = L.toggleGroupSearchPlaceholder;
    search.addEventListener('input', () => {
        keyword = search.value.trim().toLowerCase();
        renderList();
    });

    // 이미 있는 토글 이름을 자동완성으로 띄워서 같은 버튼에 넣기 쉽게 한다.
    const datalist = document.createElement('datalist');
    datalist.id = `custom_preset_bulk_toggle_names_${Date.now()}`;
    for (const label of new Set(Array.from(model.keys(), key => parseGroupKey(key).label))) {
        const option = document.createElement('option');
        option.value = label;
        datalist.appendChild(option);
    }

    const list = document.createElement('div');
    list.className = 'custom_preset_group_member_list custom_preset_bulk_toggle_list';

    const visiblePrompts = () => prompts.filter(prompt => matchesSearch(prompt, keyword));

    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'menu_button';

    const updateCreateBtn = () => {
        createBtn.textContent = L.toggleBulkCreate(selected.size);
        createBtn.disabled = selected.size === 0;
        createBtn.style.opacity = selected.size === 0 ? '0.5' : '';
    };

    function renderList() {
        list.innerHTML = '';
        const visible = visiblePrompts();
        if (visible.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'custom_preset_empty_message';
            empty.textContent = keyword ? L.noSearchResults : L.noPromptsInPreset;
            list.appendChild(empty);
            return;
        }

        for (const prompt of visible) {
            const row = document.createElement('div');
            row.className = 'custom_preset_bulk_toggle_row';

            const label = document.createElement('label');
            label.className = 'checkbox_label custom_preset_group_member';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = selected.has(prompt.identifier);

            const nameSpan = document.createElement('span');
            nameSpan.className = 'custom_preset_group_member_name';
            nameSpan.textContent = prompt.name;

            label.appendChild(checkbox);
            label.appendChild(nameSpan);

            const groups = getMembershipFromModel(model, prompt.identifier).map(n => parseGroupKey(n).label);
            if (groups.length > 0) {
                const badge = document.createElement('span');
                badge.className = 'custom_preset_group_member_others';
                badge.textContent = groups.join(', ');
                label.appendChild(badge);
            }
            row.appendChild(label);

            // 이름 칸은 체크한 줄에만 보인다. label 밖에 둬야 칸을 눌러도 체크가 풀리지 않는다.
            const nameInput = document.createElement('input');
            nameInput.className = 'text_pole';
            nameInput.type = 'text';
            nameInput.placeholder = L.toggleBulkNamePlaceholder;
            nameInput.setAttribute('list', datalist.id);
            nameInput.dataset.identifier = prompt.identifier;
            nameInput.value = selected.get(prompt.identifier) || '';
            nameInput.style.display = checkbox.checked ? '' : 'none';
            nameInput.addEventListener('input', () => {
                selected.set(prompt.identifier, nameInput.value);
            });
            row.appendChild(nameInput);

            checkbox.addEventListener('change', () => {
                if (checkbox.checked) {
                    selected.set(prompt.identifier, nameInput.value);
                    nameInput.style.display = '';
                    nameInput.focus();
                } else {
                    selected.delete(prompt.identifier);
                    nameInput.style.display = 'none';
                }
                updateCreateBtn();
            });

            list.appendChild(row);
        }
    }

    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_group_footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'menu_button';
    cancelBtn.textContent = L.cancel;
    cancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });

    const focusPrompt = (identifier) => {
        if (!visiblePrompts().some(prompt => prompt.identifier === identifier)) {
            search.value = '';
            keyword = '';
            renderList();
        }
        const input = Array.from(list.querySelectorAll('input.text_pole')).find(el => el.dataset.identifier === identifier);
        input?.focus();
    };

    createBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (selected.size === 0) return;
        // 프롬프트 순서대로 넣어야 새 버튼 순서도 프리셋 순서를 따른다.
        const picks = [];
        for (const prompt of prompts) {
            if (!selected.has(prompt.identifier)) continue;
            const label = String(selected.get(prompt.identifier) || '').trim();
            if (!label) {
                toastr.warning(L.toggleBulkNameMissing(prompt.name));
                focusPrompt(prompt.identifier);
                return;
            }
            if (!isValidGroupNamePart(label)) {
                focusPrompt(prompt.identifier);
                return;
            }
            picks.push({ identifier: prompt.identifier, label });
        }
        const touched = addNamedToggles(model, picks);
        removeModal();
        onDone(touched);
    });

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(createBtn);

    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(search);
    modal.appendChild(datalist);
    modal.appendChild(list);
    modal.appendChild(btnRow);

    renderList();
    updateCreateBtn();

    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', () => removeModal());

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    requestAnimationFrame(positionModal);
    window.addEventListener('resize', positionModal);
    window.visualViewport?.addEventListener('resize', positionModal);
}

/**
 * 다른 프리셋의 프롬프트를 지금 프리셋의 프롬프트와 자동으로 짝짓는다.
 * identifier가 같으면 우선 연결하고, 남은 것은 이름이 같은 것끼리 순서대로 연결한다.
 * @param {{identifier: string, name: string}[]} sourcePrompts
 * @param {{identifier: string, name: string}[]} targetPrompts
 * @returns {Map<string, string>} 원본 identifier → 대상 identifier
 */
function matchPromptsForMove(sourcePrompts, targetPrompts) {
    const mapping = new Map();
    const used = new Set();
    const targetIds = new Set(targetPrompts.map(prompt => prompt.identifier));

    for (const source of sourcePrompts) {
        if (!targetIds.has(source.identifier)) continue;
        mapping.set(source.identifier, source.identifier);
        used.add(source.identifier);
    }

    const normalize = (name) => String(name || '').trim();
    for (const source of sourcePrompts) {
        if (mapping.has(source.identifier)) continue;
        const name = normalize(source.name);
        if (!name) continue;
        const target = targetPrompts.find(prompt => !used.has(prompt.identifier) && normalize(prompt.name) === name);
        if (!target) continue;
        mapping.set(source.identifier, target.identifier);
        used.add(target.identifier);
    }
    return mapping;
}

/**
 * 원본 프리셋의 토글 구성을 짝지은 프롬프트에 옮겨 넣는다. 기존 토글은 지우지 않고 추가만 한다.
 * @param {Map<string, Set<string>>} model - 편집 중인 지금 프리셋의 모델
 * @param {Map<string, Set<string>>} sourceModel - 원본 프리셋의 모델
 * @param {Map<string, string>} mapping - 원본 identifier → 대상 identifier
 * @returns {string[]} 프롬프트가 새로 들어간 토글 키 (중복 없음)
 */
function applyToggleMove(model, sourceModel, mapping) {
    const touched = [];
    for (const [key, sourceMembers] of sourceModel) {
        for (const sourceId of sourceMembers) {
            const targetId = mapping.get(sourceId);
            if (!targetId) continue;
            if (!model.has(key)) model.set(key, new Set());
            const members = model.get(key);
            if (members.has(targetId)) continue;
            members.add(targetId);
            if (!touched.includes(key)) touched.push(key);
        }
    }
    return touched;
}

/**
 * 이사 종류를 고르는 창. 토글 프리셋 기능이 꺼져 있으면 묻지 않고 토글 버튼 이사로 간다.
 * @param {{targetPrompts: object[], model: Map<string, Set<string>>, onDone: (touched: string[]) => void}} options
 */
function showToggleMoveChoice(options) {
    if (getFeatureSettings().showTogglePresetFeature === false) {
        showToggleMoveModal(options);
        return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay custom_preset_name_picker_overlay';
    const modal = document.createElement('div');
    modal.className = 'custom_preset_position_modal custom_preset_name_picker_modal custom_preset_move_choice_modal';

    const positionModal = () => {
        modal.style.top = Math.max(10, (window.innerHeight - modal.offsetHeight) / 2) + 'px';
        modal.style.left = Math.max(10, (window.innerWidth - modal.offsetWidth) / 2) + 'px';
    };
    const removeModal = () => {
        overlay.remove();
        modal.remove();
    };

    const title = document.createElement('h3');
    title.textContent = L.toggleMoveChoiceTitle;
    title.style.marginBottom = '10px';
    modal.appendChild(title);

    const choices = [
        { mode: 'buttons', icon: 'fa-toggle-on', label: L.toggleMoveChoiceButtons, note: L.toggleMoveChoiceButtonsNote },
        { mode: 'presets', icon: 'fa-layer-group', label: L.toggleMoveChoicePresets, note: L.toggleMoveChoicePresetsNote },
    ];
    for (const choice of choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'menu_button custom_preset_move_choice_btn';
        const head = document.createElement('span');
        head.innerHTML = `<i class="fa-solid ${choice.icon}"></i> `;
        head.append(choice.label);
        const note = document.createElement('small');
        note.textContent = choice.note;
        btn.appendChild(head);
        btn.appendChild(note);
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            removeModal();
            if (choice.mode === 'presets') showTogglePresetMoveModal();
            else showToggleMoveModal(options);
        });
        modal.appendChild(btn);
    }

    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_group_footer';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'menu_button';
    cancelBtn.textContent = L.cancel;
    cancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });
    btnRow.appendChild(cancelBtn);
    modal.appendChild(btnRow);

    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', () => removeModal());

    document.body.appendChild(overlay);
    document.body.appendChild(modal);
    requestAnimationFrame(positionModal);
}

/**
 * 다른 프리셋의 토글을 가져오는 창. 결과는 토글 관리창의 편집 모델에만 들어간다.
 * @param {{targetPrompts: object[], model: Map<string, Set<string>>, onDone: (touched: string[]) => void}} options
 */
function showToggleMoveModal({ targetPrompts, model, onDone }) {
    const activeName = getActivePresetName();
    const presetNames = getPresetNames().filter(name => name !== activeName);
    if (presetNames.length === 0) {
        toastr.warning(L.toggleMoveNoOtherPresets);
        return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay custom_preset_name_picker_overlay';

    const modal = document.createElement('div');
    modal.className = 'custom_preset_position_modal custom_preset_name_picker_modal custom_preset_bulk_toggle_modal';

    let lastViewWidth = -1;
    const positionModal = () => {
        modal.style.top = Math.max(10, (window.innerHeight - modal.offsetHeight) / 2) + 'px';
        const viewWidth = window.innerWidth;
        if (viewWidth === lastViewWidth) return;
        lastViewWidth = viewWidth;
        modal.style.left = Math.max(10, (viewWidth - modal.offsetWidth) / 2) + 'px';
    };

    const removeModal = () => {
        window.removeEventListener('resize', positionModal);
        window.visualViewport?.removeEventListener('resize', positionModal);
        overlay.remove();
        modal.remove();
    };

    let sourceModel = new Map();
    /** @type {Map<string, string>} 원본 identifier → 대상 identifier */
    let mapping = new Map();

    const title = document.createElement('h3');
    title.textContent = L.toggleMoveTitle;
    title.style.marginBottom = '8px';

    const desc = document.createElement('p');
    desc.textContent = L.toggleMoveDesc;
    desc.style.marginBottom = '10px';
    desc.style.opacity = '0.7';
    desc.style.fontSize = '0.9em';

    const presetSelect = document.createElement('select');
    presetSelect.className = 'text_pole';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = L.toggleMovePickPreset;
    presetSelect.appendChild(placeholder);
    for (const name of presetNames) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        presetSelect.appendChild(option);
    }

    const status = document.createElement('div');
    status.className = 'custom_preset_group_pane_label';

    const list = document.createElement('div');
    list.className = 'custom_preset_group_member_list custom_preset_bulk_toggle_list';

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'menu_button';

    const updateStatus = (total) => {
        status.textContent = total > 0 ? L.toggleMoveStatus(total, mapping.size) : '';
        applyBtn.textContent = L.toggleMoveApply(mapping.size);
        applyBtn.disabled = mapping.size === 0;
        applyBtn.style.opacity = mapping.size === 0 ? '0.5' : '';
        requestAnimationFrame(positionModal);
    };

    function renderList() {
        list.innerHTML = '';
        const sourcePreset = presetSelect.value ? getPresetByName(presetSelect.value) : null;
        if (!sourcePreset) {
            sourceModel = new Map();
            mapping = new Map();
            updateStatus(0);
            return;
        }

        sourceModel = buildQuickToggleGroupModel(sourcePreset);
        const sourcePrompts = getOrderedPrompts(sourcePreset)
            .map(({ prompt }) => prompt)
            .filter(prompt => getMembershipFromModel(sourceModel, prompt.identifier).length > 0);

        if (sourcePrompts.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'custom_preset_empty_message';
            empty.textContent = L.toggleMoveNoToggles;
            list.appendChild(empty);
            mapping = new Map();
            updateStatus(0);
            return;
        }

        mapping = matchPromptsForMove(sourcePrompts, targetPrompts);

        for (const source of sourcePrompts) {
            const row = document.createElement('div');
            row.className = 'custom_preset_move_row';

            const head = document.createElement('div');
            head.className = 'custom_preset_group_member';

            const nameSpan = document.createElement('span');
            nameSpan.className = 'custom_preset_group_member_name';
            nameSpan.textContent = source.name;

            const badge = document.createElement('span');
            badge.className = 'custom_preset_group_member_others';
            badge.textContent = getMembershipFromModel(sourceModel, source.identifier).map(n => parseGroupKey(n).label).join(', ');

            head.appendChild(nameSpan);
            head.appendChild(badge);

            const targetSelect = document.createElement('select');
            targetSelect.className = 'text_pole';
            const skip = document.createElement('option');
            skip.value = '';
            skip.textContent = L.toggleMoveSkip;
            targetSelect.appendChild(skip);
            for (const target of targetPrompts) {
                const option = document.createElement('option');
                option.value = target.identifier;
                option.textContent = target.name;
                targetSelect.appendChild(option);
            }
            targetSelect.value = mapping.get(source.identifier) || '';
            row.classList.toggle('unmatched', !targetSelect.value);
            targetSelect.addEventListener('change', () => {
                if (targetSelect.value) mapping.set(source.identifier, targetSelect.value);
                else mapping.delete(source.identifier);
                row.classList.toggle('unmatched', !targetSelect.value);
                updateStatus(sourcePrompts.length);
            });

            row.appendChild(head);
            row.appendChild(targetSelect);
            list.appendChild(row);
        }
        updateStatus(sourcePrompts.length);
    }

    presetSelect.addEventListener('change', renderList);

    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_group_footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'menu_button';
    cancelBtn.textContent = L.cancel;
    cancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });

    applyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (mapping.size === 0) return;
        const touched = applyToggleMove(model, sourceModel, mapping);
        removeModal();
        onDone(touched);
    });

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(applyBtn);

    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(presetSelect);
    modal.appendChild(status);
    modal.appendChild(list);
    modal.appendChild(btnRow);

    renderList();

    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', () => removeModal());

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    requestAnimationFrame(positionModal);
    window.addEventListener('resize', positionModal);
    window.visualViewport?.addEventListener('resize', positionModal);
}

/**
 * 원본 토글 프리셋을 지금 프리셋의 프롬프트 기준 켜짐/꺼짐 목록으로 바꾼다. 원본에서 못 찾은 프롬프트는 지금 상태로 채운다.
 * @param {Record<string, boolean>} mapped - 대상 identifier 기준으로 옮겨 적은 조합
 * @param {{identifier: string, enabled: boolean}[]} targets - 지금 프리셋의 프롬프트와 현재 상태
 * @returns {{state: Record<string, boolean>, unmatched: Set<string>}}
 */
function buildTogglePresetDraft(mapped, targets) {
    const state = {};
    const unmatched = new Set();
    for (const target of targets) {
        const found = Object.hasOwn(mapped, target.identifier);
        if (!found) unmatched.add(target.identifier);
        Object.defineProperty(state, target.identifier, {
            value: found ? !!mapped[target.identifier] : !!target.enabled, enumerable: true, writable: true, configurable: true,
        });
    }
    return { state, unmatched };
}

/**
 * 다른 프리셋의 토글 프리셋(켜짐/꺼짐 조합)을 가져오는 창. 가져오면 파일에 바로 저장한다.
 */
function showTogglePresetMoveModal() {
    const activeName = getActivePresetName();
    const existingPresetNames = getPresetNames();
    const storage = getTogglePresetsStorage();
    const listNames = (presetName) => Object.keys((Object.hasOwn(storage, presetName) && storage[presetName]) || {}).filter(n => n !== 'default');
    // 토글 프리셋은 이름이 바뀌었거나 지워진 프리셋 밑에도 남아 있으므로 저장소의 이름을 기준으로 삼는다
    const presetNames = Object.keys(storage).filter(name => name !== activeName && listNames(name).length > 0);
    if (presetNames.length === 0) {
        toastr.warning(L.togglePresetMoveNoSource);
        return;
    }
    const existing = ['default', ...listNames(activeName)];
    const targets = getOrderedPrompts(getActivePromptManagerPreset())
        .filter(item => item.isLinked)
        .map(item => ({ identifier: item.prompt.identifier, name: item.prompt.name, enabled: item.isEnabled }));

    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay custom_preset_name_picker_overlay';

    const modal = document.createElement('div');
    modal.className = 'custom_preset_position_modal custom_preset_name_picker_modal custom_preset_bulk_toggle_modal';

    let lastViewWidth = -1;
    const positionModal = () => {
        modal.style.top = Math.max(10, (window.innerHeight - modal.offsetHeight) / 2) + 'px';
        const viewWidth = window.innerWidth;
        if (viewWidth === lastViewWidth) return;
        lastViewWidth = viewWidth;
        modal.style.left = Math.max(10, (viewWidth - modal.offsetWidth) / 2) + 'px';
    };

    const removeModal = () => {
        window.removeEventListener('resize', positionModal);
        window.visualViewport?.removeEventListener('resize', positionModal);
        overlay.remove();
        modal.remove();
    };

    /** @type {Map<string, {state: Record<string, boolean>, unmatched: Set<string>}>} 토글 프리셋 이름 → 가져올 내용 */
    let drafts = new Map();
    /** @type {Set<string>} 가져오기로 체크한 토글 프리셋 이름 */
    let picked = new Set();
    let viewing = '';
    let onlyUnmatched = false;

    const title = document.createElement('h3');
    title.textContent = L.togglePresetMoveTitle;
    title.style.marginBottom = '8px';

    const desc = document.createElement('p');
    desc.textContent = L.togglePresetMoveDesc;
    desc.style.marginBottom = '10px';
    desc.style.opacity = '0.7';
    desc.style.fontSize = '0.9em';

    const presetSelect = document.createElement('select');
    presetSelect.className = 'text_pole';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = L.toggleMovePickPreset;
    presetSelect.appendChild(placeholder);
    for (const name of presetNames) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = existingPresetNames.includes(name) ? name : L.togglePresetMoveGone(name);
        presetSelect.appendChild(option);
    }

    const list = document.createElement('div');
    list.className = 'custom_preset_group_member_list custom_preset_bulk_toggle_list';

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'menu_button';

    const updateApply = () => {
        applyBtn.textContent = L.togglePresetMoveApply(picked.size);
        applyBtn.disabled = picked.size === 0;
        applyBtn.style.opacity = picked.size === 0 ? '0.5' : '';
        requestAnimationFrame(positionModal);
    };

    const makeLabel = (text) => {
        const label = document.createElement('div');
        label.className = 'custom_preset_group_pane_label';
        label.textContent = text;
        return label;
    };

    const countText = (name) => {
        const values = Object.values(drafts.get(name).state);
        const on = values.filter(Boolean).length;
        return L.togglePresetMoveCounts(on, values.length - on);
    };

    function renderList() {
        list.innerHTML = '';
        drafts = new Map();
        picked = new Set();
        viewing = '';
        const sourceName = presetSelect.value;
        if (!sourceName) {
            updateApply();
            return;
        }
        const sourceSets = storage[sourceName];
        const names = listNames(sourceName);
        const importable = names.filter(name => !existing.includes(name));

        // 원본 프롬프트를 지금 프리셋의 프롬프트와 자동으로 짝지어 조합을 옮겨 적는다
        const ids = new Set(importable.flatMap(name => Object.keys(sourceSets[name] || {})));
        const sourcePreset = existingPresetNames.includes(sourceName) ? getPresetByName(sourceName) : null;
        const sourcePrompts = [];
        for (const { prompt } of (sourcePreset ? getOrderedPrompts(sourcePreset) : [])) {
            if (!ids.delete(prompt.identifier)) continue;
            sourcePrompts.push({ identifier: prompt.identifier, name: prompt.name });
        }
        for (const id of ids) sourcePrompts.push({ identifier: id, name: '' });
        const mapping = matchPromptsForMove(sourcePrompts, targets);
        const mappedSets = mapTogglePresetsForMove(sourceSets, existing, mapping, new Set());
        for (const name of importable) drafts.set(name, buildTogglePresetDraft(mappedSets[name] || {}, targets));

        // 1) 가져올 토글 프리셋 고르기
        list.appendChild(makeLabel(L.togglePresetMoveListLabel));
        /** @type {Map<string, HTMLElement>} */
        const infoSpans = new Map();
        for (const name of names) {
            const taken = !importable.includes(name);
            const row = document.createElement('label');
            row.className = 'checkbox_label custom_preset_group_member';
            const check = document.createElement('input');
            check.type = 'checkbox';
            check.checked = !taken;
            check.disabled = taken;
            if (!taken) picked.add(name);
            check.addEventListener('change', () => {
                if (check.checked) picked.add(name);
                else picked.delete(name);
                updateApply();
            });
            const nameSpan = document.createElement('span');
            nameSpan.className = 'custom_preset_group_member_name';
            nameSpan.textContent = name;
            const info = document.createElement('span');
            info.className = 'custom_preset_group_member_others';
            info.textContent = taken ? L.togglePresetMoveExists : countText(name);
            if (!taken) infoSpans.set(name, info);
            row.appendChild(check);
            row.appendChild(nameSpan);
            row.appendChild(info);
            list.appendChild(row);
        }

        if (importable.length === 0) {
            updateApply();
            return;
        }

        // 2) 가져오면 지금 프리셋이 어떻게 되는지 보여 주고, 눌러서 고치게 한다
        viewing = importable[0];
        const viewLabel = makeLabel('');
        list.appendChild(viewLabel);

        if (importable.length > 1) {
            const viewSelect = document.createElement('select');
            viewSelect.className = 'text_pole custom_preset_tpmove_view';
            for (const name of importable) {
                const option = document.createElement('option');
                option.value = name;
                option.textContent = name;
                viewSelect.appendChild(option);
            }
            viewSelect.addEventListener('change', () => {
                viewing = viewSelect.value;
                renderRows();
            });
            list.appendChild(viewSelect);
        }

        const note = document.createElement('div');
        note.className = 'custom_preset_tpmove_note';
        list.appendChild(note);

        const filterRow = document.createElement('label');
        filterRow.className = 'checkbox_label custom_preset_group_member';
        const filterCheck = document.createElement('input');
        filterCheck.type = 'checkbox';
        filterCheck.checked = onlyUnmatched;
        filterCheck.addEventListener('change', () => {
            onlyUnmatched = filterCheck.checked;
            renderRows();
        });
        const filterText = document.createElement('span');
        filterText.textContent = L.togglePresetMoveOnlyUnmatched;
        filterRow.appendChild(filterCheck);
        filterRow.appendChild(filterText);
        list.appendChild(filterRow);

        const rows = document.createElement('div');
        list.appendChild(rows);

        function renderRows() {
            rows.innerHTML = '';
            const draft = drafts.get(viewing);
            viewLabel.textContent = L.togglePresetMoveViewLabel(viewing);
            note.textContent = draft.unmatched.size > 0
                ? L.togglePresetMoveUnmatchedInfo(draft.unmatched.size)
                : L.togglePresetMoveAllMatched(targets.length);
            filterRow.style.display = draft.unmatched.size > 0 ? '' : 'none';
            const showOnlyUnmatched = onlyUnmatched && draft.unmatched.size > 0;

            for (const target of targets) {
                const missing = draft.unmatched.has(target.identifier);
                if (showOnlyUnmatched && !missing) continue;

                const row = document.createElement('div');
                row.className = 'custom_preset_group_member custom_preset_tpmove_row';
                row.classList.toggle('unmatched', missing);
                const icon = document.createElement('i');
                const paint = () => {
                    const on = draft.state[target.identifier];
                    icon.className = `fa-solid ${on ? 'fa-toggle-on' : 'fa-toggle-off'} custom_preset_tpmove_icon`;
                    row.classList.toggle('off', !on);
                };
                paint();
                const nameSpan = document.createElement('span');
                nameSpan.className = 'custom_preset_group_member_name';
                nameSpan.textContent = target.name;
                row.appendChild(icon);
                row.appendChild(nameSpan);
                if (missing) {
                    const badge = document.createElement('span');
                    badge.className = 'custom_preset_group_member_others';
                    badge.textContent = L.togglePresetMoveUnmatchedBadge;
                    row.appendChild(badge);
                }
                row.addEventListener('click', () => {
                    draft.state[target.identifier] = !draft.state[target.identifier];
                    paint();
                    infoSpans.get(viewing).textContent = countText(viewing);
                });
                rows.appendChild(row);
            }
            requestAnimationFrame(positionModal);
        }

        renderRows();
        updateApply();
    }

    presetSelect.addEventListener('change', renderList);

    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_group_footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'menu_button';
    cancelBtn.textContent = L.cancel;
    cancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });

    applyBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (picked.size === 0) return;
        const entries = {};
        for (const name of picked) {
            Object.defineProperty(entries, name, { value: drafts.get(name).state, enumerable: true, writable: true, configurable: true });
        }
        applyBtn.disabled = true;
        try {
            const imported = await importTogglePresets(activeName, entries);
            removeModal();
            toastr.success(L.toggleMovePresetsAdded(imported));
        } catch (error) {
            reportToggleStorageError(error);
            applyBtn.disabled = false;
        }
    });

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(applyBtn);

    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(presetSelect);
    modal.appendChild(list);
    modal.appendChild(btnRow);

    renderList();

    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', () => removeModal());

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    requestAnimationFrame(positionModal);
    window.addEventListener('resize', positionModal);
    window.visualViewport?.addEventListener('resize', positionModal);
}

function showQuickToggleGroupModal() {
    const preset = getActivePromptManagerPreset();
    const allPrompts = getOrderedPrompts(preset);

    if (allPrompts.length === 0) {
        toastr.warning(L.noPromptsInPreset);
        return;
    }

    const initialModel = buildQuickToggleGroupModel(preset);
    // 편집용 사본 (취소 시 그대로 버린다)
    const model = new Map(Array.from(initialModel, ([name, members]) => [name, new Set(members)]));
    let selectedGroup = model.keys().next().value || '';
    let memberKeyword = '';

    // 다른 모달과 같은 방식으로 JS가 위치를 잡는다.
    // (CSS로 중앙정렬하면 상위 요소의 transform 때문에 기준이 어긋난다)
    let lastViewWidth = -1;
    const positionModal = () => {
        modal.style.top = Math.max(10, (window.innerHeight - modal.offsetHeight) / 2) + 'px';

        // 키보드가 올라올 때는 세로만 바뀐다. 가로까지 다시 계산하면 모달이 좌우로 흔들린다.
        const viewWidth = window.innerWidth;
        if (viewWidth === lastViewWidth) return;
        lastViewWidth = viewWidth;
        modal.style.left = Math.max(10, (viewWidth - modal.offsetWidth) / 2) + 'px';
    };

    const removeModal = () => {
        window.removeEventListener('resize', positionModal);
        window.visualViewport?.removeEventListener('resize', positionModal);
        overlay.remove();
        modal.remove();
    };

    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay';

    const modal = document.createElement('div');
    modal.className = 'custom_preset_position_modal custom_preset_group_modal';

    const title = document.createElement('h3');
    title.textContent = L.toggleGroupTitle;
    title.style.marginBottom = '10px';

    const desc = document.createElement('p');
    desc.textContent = L.toggleGroupDesc;
    desc.style.marginBottom = '10px';
    desc.style.opacity = '0.7';
    desc.style.fontSize = '0.9em';
    desc.style.whiteSpace = 'pre-line';

    // ----- 좌: 그룹 목록 / 우: 멤버 선택 -----
    const body = document.createElement('div');
    body.className = 'custom_preset_group_body';

    const groupPane = document.createElement('div');
    groupPane.className = 'custom_preset_group_pane';

    const groupPaneLabel = document.createElement('label');
    groupPaneLabel.textContent = L.toggleGroupListLabel;
    groupPaneLabel.className = 'custom_preset_group_pane_label';

    const groupList = document.createElement('div');
    groupList.className = 'custom_preset_group_list';

    const groupActions = document.createElement('div');
    groupActions.className = 'custom_preset_group_actions';

    const memberPane = document.createElement('div');
    memberPane.className = 'custom_preset_group_pane';

    const memberPaneLabel = document.createElement('label');
    memberPaneLabel.className = 'custom_preset_group_pane_label';

    const memberSearch = document.createElement('input');
    memberSearch.className = 'text_pole';
    memberSearch.type = 'text';
    memberSearch.placeholder = L.toggleGroupSearchPlaceholder;
    memberSearch.addEventListener('input', () => {
        memberKeyword = memberSearch.value.trim().toLowerCase();
        renderMembers();
    });

    const memberList = document.createElement('div');
    memberList.className = 'custom_preset_group_member_list';

    function renderGroups() {
        groupList.innerHTML = '';

        if (model.size === 0) {
            const empty = document.createElement('div');
            empty.className = 'custom_preset_empty_message';
            empty.textContent = L.toggleGroupEmpty;
            groupList.appendChild(empty);
            return;
        }

        for (const [name, members] of model) {
            const { setName, folderName, label } = parseGroupKey(name);
            const row = document.createElement('div');
            row.className = 'custom_preset_group_row';
            if (name === selectedGroup) row.classList.add('selected');

            const nameSpan = document.createElement('span');
            nameSpan.className = 'custom_preset_group_row_name';
            nameSpan.textContent = label;
            nameSpan.title = name;

            const countSpan = document.createElement('span');
            countSpan.className = 'custom_preset_group_row_count';
            countSpan.textContent = L.toggleGroupMemberCount(members.size);

            row.appendChild(nameSpan);

            // 태그와 폴더는 정하는 것이 달라서 같이 붙을 수 있다. 둘 다 있으면 둘 다 보여준다.
            if (folderName) {
                const folderBadge = document.createElement('span');
                folderBadge.className = 'custom_preset_group_row_set custom_preset_group_row_folder';
                folderBadge.innerHTML = '<i class="fa-solid fa-folder"></i> ';
                folderBadge.append(folderName);
                folderBadge.title = L.toggleGroupInFolder(folderName);
                row.appendChild(folderBadge);
            }

            if (setName) {
                const setBadge = document.createElement('span');
                setBadge.className = 'custom_preset_group_row_set';
                setBadge.textContent = setName;
                setBadge.title = L.toggleGroupInSet(setName);
                row.appendChild(setBadge);
            }

            row.appendChild(countSpan);
            row.addEventListener('click', () => {
                selectedGroup = name;
                renderGroups();
                renderMembers();
            });
            groupList.appendChild(row);
        }
    }

    function renderMembers() {
        memberList.innerHTML = '';
        memberPaneLabel.textContent = selectedGroup
            ? L.toggleGroupMembersOf(parseGroupKey(selectedGroup).label)
            : L.toggleGroupMembersLabel;

        if (!selectedGroup) {
            const empty = document.createElement('div');
            empty.className = 'custom_preset_empty_message';
            empty.textContent = L.toggleGroupSelectFirst;
            memberList.appendChild(empty);
            return;
        }

        const members = model.get(selectedGroup);
        const visible = allPrompts.filter(({ prompt }) => matchesSearch(prompt, memberKeyword));

        if (visible.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'custom_preset_empty_message';
            empty.textContent = L.noSearchResults;
            memberList.appendChild(empty);
            return;
        }

        for (const { prompt, isLinked } of visible) {
            const label = document.createElement('label');
            label.className = 'checkbox_label custom_preset_group_member';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = members.has(prompt.identifier);
            checkbox.addEventListener('change', () => {
                if (checkbox.checked) {
                    members.add(prompt.identifier);
                } else {
                    members.delete(prompt.identifier);
                }
                renderGroups();
                updateMemberBadges(label, prompt);
            });

            const nameSpan = document.createElement('span');
            nameSpan.className = 'custom_preset_group_member_name';
            nameSpan.textContent = prompt.name;
            nameSpan.title = prompt.name;

            label.appendChild(checkbox);
            label.appendChild(nameSpan);

            if (!isLinked) {
                const badge = document.createElement('span');
                badge.className = 'custom_preset_prompt_status';
                badge.textContent = L.unlinked;
                badge.title = L.unlinkedTitle;
                label.appendChild(badge);
            }

            updateMemberBadges(label, prompt);
            memberList.appendChild(label);
        }
    }

    /** 이 프롬프트가 지금 선택한 그룹 말고 어디에 더 속해 있는지 표시 */
    function updateMemberBadges(label, prompt) {
        label.querySelector('.custom_preset_group_member_others')?.remove();
        const others = getMembershipFromModel(model, prompt.identifier)
            .filter(n => n !== selectedGroup)
            .map(n => parseGroupKey(n).label);
        if (others.length === 0) return;

        const badge = document.createElement('span');
        badge.className = 'custom_preset_group_member_others';
        badge.textContent = others.join(', ');
        badge.title = L.toggleGroupAlsoIn(others.join(', '));
        label.appendChild(badge);
    }

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'menu_button';
    addBtn.innerHTML = `<i class="fa-solid fa-plus"></i> ${L.toggleGroupAdd}`;
    addBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = makeGroupKey({ label: prompt(L.toggleGroupNewPrompt) }, model);
        if (!key) return;
        model.set(key, new Set());
        selectedGroup = key;
        renderGroups();
        renderMembers();
    });

    const bulkBtn = document.createElement('button');
    bulkBtn.type = 'button';
    bulkBtn.className = 'menu_button';
    bulkBtn.innerHTML = `<i class="fa-solid fa-list-check"></i> ${L.toggleBulkButton}`;
    bulkBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        // 버튼은 프롬프트 매니저에 연결된 프롬프트에만 생기므로 연결된 것만 보여준다.
        const linked = allPrompts.filter(({ isLinked }) => isLinked).map(({ prompt }) => prompt);
        showBulkIndividualToggleModal({
            prompts: linked,
            model,
            onDone: (created) => {
                if (created.length === 0) return;
                selectedGroup = created[0];
                renderGroups();
                renderMembers();
                toastr.info(L.toggleBulkAdded(created.length));
            },
        });
    });

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'menu_button';
    renameBtn.innerHTML = '<i class="fa-solid fa-pencil"></i>';
    renameBtn.title = L.toggleGroupRenameTitle;
    renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!selectedGroup) return;
        // 이름만 바꾸고 지금 붙어 있는 태그/폴더는 그대로 유지한다.
        const parsed = parseGroupKey(selectedGroup);
        const key = makeGroupKey({ ...parsed, label: prompt(L.toggleGroupRenamePrompt, parsed.label) }, model, selectedGroup);
        if (!key || key === selectedGroup) return;

        renameGroupKeyInPlace(model, selectedGroup, key);
        selectedGroup = key;
        renderGroups();
        renderMembers();
    });

    /**
     * 선택한 그룹의 태그 또는 폴더를 다시 지정한다.
     * 태그는 동작을, 폴더는 위치를 정하는 별개의 값이라 한쪽만 바꾸고 다른 쪽은 그대로 둔다.
     * 이름은 직접 치는 대신 이미 쓰고 있는 것 중에서 고르게 한다. (오타로 묶음이 갈라지는 것 방지)
     * @param {string} field - 'setName' | 'folderName'
     */
    const assignContainer = (field) => {
        if (!selectedGroup) return;
        const parsed = parseGroupKey(selectedGroup);
        const isFolder = field === 'folderName';

        // 저장 전 편집분까지 반영되도록 관리창의 편집용 모델에서 이름을 모은다.
        const names = [];
        for (const key of model.keys()) {
            const name = parseGroupKey(key)[field];
            if (name && !names.includes(name)) names.push(name);
        }

        showQuickToggleNamePickerModal({
            title: isFolder ? L.toggleGroupPickFolderTitle : L.toggleGroupPickSetTitle,
            desc: isFolder ? L.toggleGroupPickFolderDesc : L.toggleGroupPickSetDesc,
            noneLabel: isFolder ? L.toggleGroupPickNoFolder : L.toggleGroupPickNoSet,
            names,
            current: parsed[field],
            onPick: (next) => {
                const key = makeGroupKey({ ...parsed, [field]: next }, model, selectedGroup);
                if (!key || key === selectedGroup) return;

                renameGroupKeyInPlace(model, selectedGroup, key);
                selectedGroup = key;
                renderGroups();
                renderMembers();
            },
        });
    };

    const setBtn = document.createElement('button');
    setBtn.type = 'button';
    setBtn.className = 'menu_button';
    setBtn.innerHTML = '<i class="fa-solid fa-tag"></i>';
    setBtn.title = L.toggleGroupSetTitle;
    setBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        assignContainer('setName');
    });

    const folderBtn = document.createElement('button');
    folderBtn.type = 'button';
    folderBtn.className = 'menu_button';
    folderBtn.innerHTML = '<i class="fa-solid fa-folder"></i>';
    folderBtn.title = L.toggleGroupFolderTitle;
    folderBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        assignContainer('folderName');
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'menu_button';
    deleteBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
    deleteBtn.title = L.toggleGroupDeleteTitle;
    deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!selectedGroup) return;
        if (!confirm(L.toggleGroupDeleteConfirm(parseGroupKey(selectedGroup).label))) return;
        model.delete(selectedGroup);
        selectedGroup = model.keys().next().value || '';
        renderGroups();
        renderMembers();
    });

    groupActions.appendChild(addBtn);
    groupActions.appendChild(bulkBtn);
    groupActions.appendChild(renameBtn);
    groupActions.appendChild(setBtn);
    groupActions.appendChild(folderBtn);
    groupActions.appendChild(deleteBtn);

    groupPane.appendChild(groupPaneLabel);
    groupPane.appendChild(groupList);
    groupPane.appendChild(groupActions);

    memberPane.appendChild(memberPaneLabel);
    memberPane.appendChild(memberSearch);
    memberPane.appendChild(memberList);

    body.appendChild(groupPane);
    body.appendChild(memberPane);

    // ----- 하단 버튼 -----
    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_group_footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'menu_button';
    cancelBtn.textContent = L.cancel;
    cancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'menu_button';
    saveBtn.textContent = L.toggleGroupSave;
    saveBtn.addEventListener('click', (e) => {
        e.stopPropagation();

        // 멤버가 없는 그룹은 저장할 곳이 없다 (그룹 정보는 멤버 프롬프트에 실려 저장되므로).
        const emptyGroups = Array.from(model).filter(([, members]) => members.size === 0).map(([name]) => name);
        for (const name of emptyGroups) model.delete(name);

        const changed = applyQuickToggleGroupModel(preset, initialModel, model);
        removeModal();

        if (emptyGroups.length > 0) {
            toastr.warning(L.toggleGroupEmptyDropped(emptyGroups.join(', ')));
        }
        if (changed === 0) {
            toastr.info(L.toggleGroupNoChange);
            return;
        }
        saveActivePreset();
        toastr.success(L.toggleGroupSaved(changed));
    });

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(saveBtn);

    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(body);
    modal.appendChild(btnRow);

    renderGroups();
    renderMembers();

    // Prevent events from bubbling up to ST's outside-click handlers
    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        modal.addEventListener(evt, stopAll);
        overlay.addEventListener(evt, stopAll);
    }
    overlay.addEventListener('click', () => removeModal());

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    requestAnimationFrame(positionModal);
    // 모바일에서 검색창을 누르면 키보드가 올라와 화면 높이가 바뀐다. 그때 다시 잡아준다.
    window.addEventListener('resize', positionModal);
    window.visualViewport?.addEventListener('resize', positionModal);
}

// 토글 관리 창을 거치지 않는 이사. 토글 버튼을 가져오면 바로 프리셋에 저장한다.
function startToggleMove() {
    const preset = getActivePromptManagerPreset();
    const allPrompts = getOrderedPrompts(preset);
    if (allPrompts.length === 0) {
        toastr.warning(L.noPromptsInPreset);
        return;
    }
    const initialModel = buildQuickToggleGroupModel(preset);
    const model = new Map(Array.from(initialModel, ([name, members]) => [name, new Set(members)]));
    showToggleMoveChoice({
        targetPrompts: allPrompts.map(({ prompt }) => prompt),
        model,
        onDone: (touched) => {
            if (touched.length === 0 || applyQuickToggleGroupModel(preset, initialModel, model) === 0) {
                toastr.info(L.toggleMoveNothing);
                return;
            }
            saveActivePreset();
            renderQuickToggleButtons();
            toastr.success(L.toggleMoveAdded(touched.length));
        },
    });
}

export function createQuickToggleGroupUI() {
    const section = document.createElement('div');
    section.id = 'custom_preset_toggle_group_section';

    const manageBtn = document.createElement('button');
    manageBtn.type = 'button';
    manageBtn.id = 'custom_preset_toggle_group_manage_btn';
    manageBtn.className = 'menu_button';
    manageBtn.innerHTML = `<i class="fa-solid fa-layer-group"></i> ${L.toggleGroupManage}`;
    manageBtn.title = L.toggleGroupManageTitle;
    manageBtn.addEventListener('click', showQuickToggleGroupModal);

    const moveBtn = document.createElement('button');
    moveBtn.type = 'button';
    moveBtn.id = 'custom_preset_toggle_move_btn';
    moveBtn.className = 'menu_button';
    moveBtn.innerHTML = `<i class="fa-solid fa-truck-moving"></i> ${L.toggleMoveButton}`;
    moveBtn.addEventListener('click', startToggleMove);

    const snapshotBtn = document.createElement('button');
    snapshotBtn.type = 'button';
    snapshotBtn.id = 'custom_preset_snapshot_btn';
    snapshotBtn.className = 'menu_button';
    snapshotBtn.innerHTML = `<i class="fa-solid fa-box-archive"></i> ${L.snapshotButton}`;
    snapshotBtn.addEventListener('click', showPresetSnapshotModal);

    section.appendChild(manageBtn);
    section.appendChild(moveBtn);
    section.appendChild(snapshotBtn);
    section.appendChild(createBatchTranslateButton());

    // 한 줄에 다 안 들어가서 줄이 넘어갈 때만 2x2로 바꾼다
    if (typeof ResizeObserver !== 'undefined') {
        let lastWidth = -1;
        new ResizeObserver(() => {
            const width = section.clientWidth;
            const count = [...section.children].filter(child => child.offsetParent !== null).length;
            const key = width * 10 + count;
            if (!width || key === lastWidth) return;
            lastWidth = key;
            section.classList.remove('custom_preset_two_rows');
            const tops = [...section.children].filter(child => child.offsetParent !== null).map(child => child.offsetTop);
            section.classList.toggle('custom_preset_two_rows', tops.length === 4 && new Set(tops).size > 1);
        }).observe(section);
    }
    return section;
}

function createQuickToggleCollapseButtonElement() {
    const button = document.createElement('div');
    button.id = 'custom_preset_quick_toggle_button';
    button.className = 'far fa-caret-square-up interactable';
    button.tabIndex = 0;
    button.style.display = 'none';
    button.title = L.expandToggle;
    return button;
}

function attachQuickToggleCollapseButtonListener(buttonElement) {
    if (quickToggleButtonListenerAttached) return;
    buttonElement.addEventListener('click', () => {
        setQuickToggleBarCollapsed(!isQuickToggleBarCollapsed());
        renderQuickToggleButtons();
    });
    quickToggleButtonListenerAttached = true;
}

export function ensureQuickToggleCollapseButton() {
    let toggleButton = document.getElementById('custom_preset_quick_toggle_button');
    const extensionsMenuButton = document.getElementById('extensionsMenuButton');

    if (!toggleButton && extensionsMenuButton) {
        toggleButton = createQuickToggleCollapseButtonElement();
        extensionsMenuButton.insertAdjacentElement('afterend', toggleButton);
        attachQuickToggleCollapseButtonListener(toggleButton);
    } else if (toggleButton && !quickToggleButtonListenerAttached) {
        attachQuickToggleCollapseButtonListener(toggleButton);
    }

    return toggleButton;
}

function updateQuickToggleCollapseButtonState(hasQuickPrompts) {
    const toggleButton = ensureQuickToggleCollapseButton();
    if (!toggleButton) return;

    const visible = isQuickToggleFeatureEnabled() && isQuickToggleCollapseFeatureEnabled() && hasQuickPrompts;
    toggleButton.style.display = visible ? 'flex' : 'none';

    if (!visible) return;

    if (isQuickToggleBarCollapsed()) {
        toggleButton.className = 'far fa-caret-square-up interactable';
        toggleButton.title = L.expandToggle;
    } else {
        toggleButton.className = 'fas fa-caret-square-down interactable';
        toggleButton.title = L.collapseToggle;
    }
}

// ========== 폴더 (버튼 하나에 접히는 묶음) ==========

// 열려 있는 폴더 메뉴는 하나뿐이다.
/**@type {{name: string, menu: HTMLElement, refresh: () => void, closeOnOutside: (e: Event) => void}|null}*/
let openFolderMenu = null;

function closeQuickToggleFolderMenu() {
    if (!openFolderMenu) return;
    window.removeEventListener('resize', closeQuickToggleFolderMenu);
    document.removeEventListener('pointerdown', openFolderMenu.closeOnOutside, true);
    document.removeEventListener('mousedown', openFolderMenu.closeOnOutside, true);
    openFolderMenu.menu.remove();
    openFolderMenu = null;
}

/**
 * 폴더 메뉴를 버튼 위(자리가 없으면 아래)에 붙인다.
 * 바가 화면 아래쪽에 있으므로 기본은 위로 띄운다.
 */
function positionQuickToggleFolderMenu(menu, anchor) {
    if (!anchor?.isConnected) return;
    const rect = anchor.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;

    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    let top = rect.top - height - 6;
    if (top < 8) top = Math.min(rect.bottom + 6, window.innerHeight - height - 8);

    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(8, top)}px`;
}

function findQuickToggleFolderButton(folderName) {
    const bar = document.getElementById('custom_preset_quick_toggle_bar');
    return bar?.querySelector(`[data-quick-toggle-folder="${CSS.escape(folderName)}"]`) || null;
}

/**
 * 폴더 안 그룹 전체를 한 번에 켜거나 끈다.
 * 끌 때는 폴더 밖에서 아직 켜져 있는 그룹이 쓰는 프롬프트를 남긴다. (그룹 버튼 하나를 끌 때와 같은 규칙)
 * @returns {boolean} 실제로 바뀐 것이 있으면 true
 */
function setQuickToggleFolderEnabled(preset, folderGroups, allGroups, enabled) {
    const promptOrderEntry = preset?.prompt_order?.find(entry => entry.character_id === GLOBAL_PROMPT_CHARACTER_ID);
    if (!promptOrderEntry?.order) return false;

    const own = new Set();
    for (const group of folderGroups) {
        for (const identifier of group.identifiers) own.add(identifier);
    }

    let targets = own;
    if (!enabled) {
        const insideFolder = new Set(folderGroups.map(group => group.name));
        const held = new Set();
        for (const other of allGroups) {
            if (insideFolder.has(other.name) || other.state !== 'on') continue;
            for (const identifier of other.identifiers) held.add(identifier);
        }
        targets = new Set(Array.from(own).filter(identifier => !held.has(identifier)));
    }
    if (targets.size === 0) return false;

    let changed = false;
    for (const item of promptOrderEntry.order) {
        if (!targets.has(item.identifier) || !!item.enabled === enabled) continue;
        item.enabled = enabled;
        changed = true;
    }
    if (!changed) return false;

    promptManager?.saveServiceSettings?.();
    promptManager?.render?.();
    return true;
}

/**
 * 폴더에서 "모두 켜기"로 실제로 켤 그룹들.
 * 같은 태그끼리는 하나만 켜질 수 있으므로 태그마다 하나씩만 고른다.
 * 이미 켜진 멤버가 있으면 그것을 두고, 없으면 첫 멤버를 켠다.
 * @returns {object[]}
 */
function pickFolderGroupsToEnable(folderGroups) {
    const picked = [];
    const bySet = new Map();

    for (const group of folderGroups) {
        if (!group.setName) {
            picked.push(group);
            continue;
        }
        if (!bySet.has(group.setName)) bySet.set(group.setName, []);
        bySet.get(group.setName).push(group);
    }

    for (const members of bySet.values()) {
        picked.push(members.find(group => group.state !== 'off') || members[0]);
    }
    return picked;
}

const FOLDER_MENU_STATE_ICONS = {
    on: 'fa-solid fa-square-check',
    partial: 'fa-solid fa-square-minus',
    off: 'fa-regular fa-square',
};

function showQuickToggleFolderMenu(folderName) {
    closeQuickToggleFolderMenu();

    const menu = document.createElement('div');
    menu.className = 'custom_preset_quick_toggle_folder_menu';
    // 메뉴 안 클릭은 바깥 클릭으로 오인해 닫히지 않게 막고,
    // ST의 다른 바깥클릭 처리로도 새지 않게 막는다.
    const stopAll = (e) => e.stopPropagation();
    for (const evt of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) {
        menu.addEventListener(evt, stopAll);
    }

    /** 메뉴는 열어둔 채로 항목 상태만 다시 그린다. (폴더는 여러 개를 연달아 켜고 끄는 것이 목적) */
    const refresh = () => {
        const preset = getActivePromptManagerPreset();
        const allGroups = getLinkedQuickToggleGroups(preset);
        const folderGroups = allGroups.filter(group => group.folderName === folderName);
        if (folderGroups.length === 0) {
            closeQuickToggleFolderMenu();
            return;
        }

        menu.innerHTML = '';

        const header = document.createElement('div');
        header.className = 'custom_preset_quick_toggle_folder_menu_header';

        const headerName = document.createElement('span');
        headerName.className = 'custom_preset_quick_toggle_folder_menu_title';
        headerName.textContent = folderName;
        header.appendChild(headerName);

        // 태그가 섞인 폴더는 전부 켜질 수가 없으므로, "켤 수 있는 것이 다 켜졌는지"로 판단한다.
        const allEnabled = pickFolderGroupsToEnable(folderGroups).every(group => group.state === 'on');
        const bulkBtn = document.createElement('button');
        bulkBtn.type = 'button';
        bulkBtn.className = 'menu_button custom_preset_quick_toggle_folder_bulk';
        bulkBtn.textContent = allEnabled ? L.toggleFolderAllOff : L.toggleFolderAllOn;
        bulkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const activePreset = getActivePromptManagerPreset();
            const groups = getLinkedQuickToggleGroups(activePreset);
            const inFolder = groups.filter(group => group.folderName === folderName);
            // 끌 때는 폴더 전체를, 켤 때는 태그마다 하나씩만.
            const targets = allEnabled ? inFolder : pickFolderGroupsToEnable(inFolder);
            if (!setQuickToggleFolderEnabled(activePreset, targets, groups, !allEnabled)) {
                toastr.info(L.toggleFolderNothingToChange);
                return;
            }
            renderQuickToggleButtons({ keepFolderMenu: true });
            refresh();
        });
        header.appendChild(bulkBtn);
        menu.appendChild(header);

        for (const group of folderGroups) {
            const row = document.createElement('div');
            row.className = 'custom_preset_quick_toggle_folder_menu_item';
            if (group.state === 'off') row.classList.add('is_off');

            const icon = document.createElement('i');
            icon.className = `${FOLDER_MENU_STATE_ICONS[group.state]} custom_preset_quick_toggle_folder_menu_icon`;

            const label = document.createElement('span');
            label.className = 'custom_preset_quick_toggle_folder_menu_label';
            label.textContent = group.label;

            const memberNames = group.prompts.map(p => p.name).join(', ');
            const lines = [group.state === 'partial'
                ? L.toggleGroupPartial(memberNames, group.enabledCount, group.identifiers.length)
                : L.togglePrompt(memberNames)];
            // 폴더 안에도 태그가 붙어 있을 수 있다. 옆 항목이 왜 같이 꺼지는지 알 수 있게 알려준다.
            if (group.setName) lines.push(L.toggleGroupInSet(group.setName));
            row.title = lines.join('\n');

            row.append(icon, label);
            row.addEventListener('click', (e) => {
                e.stopPropagation();
                const activePreset = getActivePromptManagerPreset();
                const groups = getLinkedQuickToggleGroups(activePreset);
                const target = groups.find(g => g.name === group.name);
                if (!target) {
                    refresh();
                    return;
                }
                toggleQuickToggleGroup(activePreset, target, groups);
                renderQuickToggleButtons({ keepFolderMenu: true });
                refresh();
            });
            menu.appendChild(row);
        }

        // 바가 다시 그려지면서 줄바꿈이 바뀔 수 있으므로 매번 버튼을 다시 찾아 붙인다.
        positionQuickToggleFolderMenu(menu, findQuickToggleFolderButton(folderName));
    };

    // 화면 전체를 덮는 투명 레이어에 기대지 않는다. 완전히 투명한 요소는 일부 모바일 브라우저에서
    // 탭 자체가 씹혀서 "바깥을 눌러도 안 닫히는" 문제가 생긴다. 대신 document에 캡처 단계로 걸어서,
    // 그 좌표에 실제로 뭐가 그려져 있든 상관없이 메뉴 바깥을 눌렀는지 직접 판정한다.
    const closeOnOutside = (e) => {
        if (menu.contains(e.target)) return;
        // 이 폴더 버튼 위라면 여기서 닫지 않는다. pointerdown이 click보다 먼저 오므로,
        // 여기서 먼저 닫아버리면 뒤이은 click(toggleQuickToggleFolderMenu)이 "닫혀 있다"고
        // 오판해 도로 열어버린다. 그 버튼의 클릭 핸들러가 열지 닫을지 직접 정하게 둔다.
        const anchor = findQuickToggleFolderButton(folderName);
        if (anchor?.contains(e.target)) return;
        closeQuickToggleFolderMenu();
    };
    document.addEventListener('pointerdown', closeOnOutside, true);
    document.addEventListener('mousedown', closeOnOutside, true);

    document.body.appendChild(menu);
    openFolderMenu = { name: folderName, menu, refresh, closeOnOutside };
    // 열려 있는 동안 화면 크기가 바뀌면 위치가 어긋난다. 다시 잡기보다 닫는 편이 덜 놀랍다.
    // refresh()가 빈 폴더를 발견하고 바로 닫을 수 있으므로 먼저 걸어둬야 리스너가 남지 않는다.
    window.addEventListener('resize', closeQuickToggleFolderMenu);
    refresh();
}

function toggleQuickToggleFolderMenu(folderName) {
    if (openFolderMenu?.name === folderName) {
        closeQuickToggleFolderMenu();
        return;
    }
    showQuickToggleFolderMenu(folderName);
}

// ========== 바 렌더링 ==========

function createQuickToggleGroupButton(group) {
    const { prompts, identifiers, state, enabledCount, label, setName } = group;
    const button = document.createElement('button');
    button.className = 'menu_button custom_preset_quick_toggle_button';
    if (state === 'off') button.classList.add('is_disabled');
    if (state === 'partial') button.classList.add('is_partial');
    // 묶음 이름이 붙어 있으면 그것은 빼고 표시한다. ("강도::약" → "약")
    button.textContent = label;

    const memberNames = prompts.map(p => p.name).join(', ');
    const lines = [state === 'partial'
        ? L.toggleGroupPartial(memberNames, enabledCount, identifiers.length)
        : L.togglePrompt(memberNames)];
    if (setName) lines.push(L.toggleGroupInSet(setName));
    button.title = lines.join('\n');

    button.addEventListener('click', () => {
        const activePreset = getActivePromptManagerPreset();
        const groups = getLinkedQuickToggleGroups(activePreset);
        const target = groups.find(g => g.name === group.name) || group;
        toggleQuickToggleGroup(activePreset, target, groups);
        renderQuickToggleButtons();
    });
    return button;
}

function createQuickToggleFolderButton(folder) {
    const onCount = folder.groups.filter(group => group.state === 'on').length;
    const hasPartial = folder.groups.some(group => group.state === 'partial');

    const button = document.createElement('button');
    button.className = 'menu_button custom_preset_quick_toggle_button custom_preset_quick_toggle_folder_button';
    button.dataset.quickToggleFolder = folder.name;
    // 안이 전부 꺼져 있으면 흐리게, 반쯤 켜진 그룹이 섞여 있으면 그룹 버튼과 같은 점선 테두리로 알린다.
    if (onCount === 0 && !hasPartial) button.classList.add('is_disabled');
    if (hasPartial) button.classList.add('is_partial');

    const label = document.createElement('span');
    label.className = 'custom_preset_quick_toggle_folder_button_label';
    label.textContent = folder.name;

    const count = document.createElement('span');
    count.className = 'custom_preset_quick_toggle_folder_button_count';
    count.textContent = `${onCount}/${folder.groups.length}`;

    const caret = document.createElement('i');
    caret.className = 'fa-solid fa-caret-down custom_preset_quick_toggle_folder_button_caret';

    button.append(label, count, caret);
    button.title = L.toggleFolderButtonTitle(folder.name, onCount, folder.groups.length);
    button.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleQuickToggleFolderMenu(folder.name);
    });
    return button;
}

/**
 * 그룹 목록을 바에 놓을 순서대로 정리한다.
 * 폴더는 첫 멤버가 있던 자리를 그대로 차지하므로 기존 버튼 순서가 흐트러지지 않는다.
 * @returns {({type: 'group', group: object}|{type: 'folder', name: string, groups: object[]})[]}
 */
function buildQuickToggleBarItems(groups) {
    const items = [];
    const folders = new Map();

    for (const group of groups) {
        if (!group.folderName) {
            items.push({ type: 'group', group });
            continue;
        }
        if (!folders.has(group.folderName)) {
            const folder = { type: 'folder', name: group.folderName, groups: [] };
            folders.set(group.folderName, folder);
            items.push(folder);
        }
        folders.get(group.folderName).groups.push(group);
    }

    return items;
}

/**
 * @param {{keepFolderMenu?: boolean}} [options] - 폴더 메뉴에서 항목을 누른 경우처럼
 *   메뉴를 열어둔 채 바만 다시 그려야 할 때 true. 이벤트 핸들러로 직접 넘어오는 경우를 위해 기본값은 false다.
 */
export function renderQuickToggleButtons(options) {
    if (!options?.keepFolderMenu) closeQuickToggleFolderMenu();

    const existingBar = document.getElementById('custom_preset_quick_toggle_bar');
    if (existingBar) existingBar.remove();

    if (!isQuickToggleFeatureEnabled()) {
        closeQuickToggleFolderMenu();
        updateQuickToggleCollapseButtonState(false);
        return;
    }

    const sendForm = document.getElementById('send_form');
    if (!sendForm) {
        closeQuickToggleFolderMenu();
        updateQuickToggleCollapseButtonState(false);
        return;
    }

    const preset = getActivePromptManagerPreset();
    const quickToggleGroups = getLinkedQuickToggleGroups(preset);
    if (quickToggleGroups.length === 0) {
        closeQuickToggleFolderMenu();
        updateQuickToggleCollapseButtonState(false);
        return;
    }

    const collapsed = isQuickToggleCollapseFeatureEnabled() ? isQuickToggleBarCollapsed() : false;
    // 바를 접으면 폴더 메뉴만 떠 있을 곳이 없다.
    if (collapsed) closeQuickToggleFolderMenu();

    const bar = document.createElement('div');
    bar.id = 'custom_preset_quick_toggle_bar';
    bar.className = `custom_preset_quick_toggle_bar ${collapsed
        ? 'custom_preset_quick_toggle_bar-collapsed'
        : 'custom_preset_quick_toggle_bar-expanded'}`;

    for (const item of buildQuickToggleBarItems(quickToggleGroups)) {
        bar.appendChild(item.type === 'folder'
            ? createQuickToggleFolderButton(item)
            : createQuickToggleGroupButton(item.group));
    }
    updateQuickToggleCollapseButtonState(true);

    const qrBar = document.getElementById('qr--bar');
    const ggQrContainer = document.getElementById('gg-qr-container');
    const ggActionContainer = document.getElementById('gg-action-button-container');

    if (ggActionContainer?.parentElement) {
        ggActionContainer.parentElement.insertBefore(bar, ggActionContainer);
        return;
    }

    if (ggQrContainer?.parentElement) {
        ggQrContainer.parentElement.insertBefore(bar, ggQrContainer);
        return;
    }

    if (qrBar?.parentElement) {
        qrBar.parentElement.insertBefore(bar, qrBar);
        return;
    }

    const anchor = document.getElementById('nonQRFormItems') || sendForm.firstElementChild;
    if (anchor?.parentElement === sendForm) {
        sendForm.insertBefore(bar, anchor);
    } else {
        sendForm.prepend(bar);
    }
}
