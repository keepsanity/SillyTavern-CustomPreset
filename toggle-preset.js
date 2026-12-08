// 토글 프리셋: 프롬프트 on/off 조합을 이름 붙여 저장하고 전환한다.
// 같은 프리셋 안에서만 쓰이며, 조합은 사용자별 파일에 저장한다.
import { promptManager } from '../../../openai.js';
import { SlashCommand } from '../../../slash-commands/SlashCommand.js';
import { ARGUMENT_TYPE, SlashCommandArgument } from '../../../slash-commands/SlashCommandArgument.js';
import { SlashCommandEnumValue } from '../../../slash-commands/SlashCommandEnumValue.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { GLOBAL_PROMPT_CHARACTER_ID } from './constants.js';
import { getActivePresetName, getPresetByName, getPresetNames } from './preset-utils.js';
import { renderPromptList } from './prompt-list.js';
import { renderQuickToggleButtons } from './quick-toggle.js';
import { getFeatureSettings, saveFeatureSettings } from './settings-store.js';
import { L } from './translations.js';

import { getTogglePresetsStorage, updateTogglePresets, reportToggleStorageError } from './toggle-storage.js';
export { getTogglePresetsStorage };

function getActiveTogglePresetTracker() {
    const settings = getFeatureSettings();
    if (!settings.activeTogglePreset || typeof settings.activeTogglePreset !== 'object') {
        settings.activeTogglePreset = {};
    }
    return settings.activeTogglePreset;
}

async function getTogglePresetsForPreset(presetName) {
    if (!presetName) return {};
    if (!Object.hasOwn(getTogglePresetsStorage(), presetName)) {
        const snapshot = captureCurrentToggleState();
        await updateTogglePresets(storage => {
            if (!Object.hasOwn(storage, presetName)) {
                Object.defineProperty(storage, presetName, {
                    value: { default: snapshot }, enumerable: true, writable: true, configurable: true,
                });
            }
        });
    }
    return getTogglePresetsStorage()[presetName];
}

function getActiveTogglePresetName(presetName) {
    const tracker = getActiveTogglePresetTracker();
    return tracker[presetName] || 'default';
}

export function setActiveTogglePresetName(presetName, togglePresetName) {
    const tracker = getActiveTogglePresetTracker();
    tracker[presetName] = togglePresetName;
    saveFeatureSettings();
}

// ========== Toggle Preset Snapshot ==========

function captureCurrentToggleState() {
    const serviceSettings = promptManager?.serviceSettings;
    if (!serviceSettings?.prompt_order) return {};
    const entry = serviceSettings.prompt_order.find(e => e.character_id === GLOBAL_PROMPT_CHARACTER_ID);
    if (!entry?.order) return {};
    const state = {};
    for (const item of entry.order) {
        state[item.identifier] = !!item.enabled;
    }
    return state;
}

export function applyTogglePresetSnapshot(snapshot) {
    const serviceSettings = promptManager?.serviceSettings;
    if (!serviceSettings?.prompt_order) return;
    const entry = serviceSettings.prompt_order.find(e => e.character_id === GLOBAL_PROMPT_CHARACTER_ID);
    if (!entry?.order) return;
    let changed = false;
    for (const item of entry.order) {
        if (Object.hasOwn(snapshot, item.identifier)) {
            const desired = !!snapshot[item.identifier];
            if (item.enabled !== desired) {
                item.enabled = desired;
                changed = true;
            }
        }
    }
    if (changed) {
        promptManager.saveServiceSettings();
        promptManager.render();
    }
    renderQuickToggleButtons();
}

// ST가 프리셋을 (재)적용하면 prompt_order를 프리셋 원본 on/off로 덮어쓴다.
// 활성 토글 프리셋이 default가 아니면 그 스냅샷을 다시 씌워 리셋을 막는다.
// (default = "프리셋 원본 그대로" 이므로 건너뜀 → 토글 프리셋 안 쓰는 사용자는 영향 없음)
export function reapplyActiveTogglePreset(presetName) {
    if (!presetName) return;
    if (getFeatureSettings().showTogglePresetFeature === false) return;
    const active = getActiveTogglePresetName(presetName);
    if (active === 'default') return;
    const presets = getTogglePresetsStorage()[presetName] || {};
    if (presets[active]) {
        applyTogglePresetSnapshot(presets[active]);
    }
}

// ========== Toggle Preset CRUD ==========

async function createTogglePreset() {
    const presetName = getActivePresetName();
    if (!presetName) return;
    const name = prompt(L.togglePresetNew);
    if (!name || !name.trim()) return;
    const trimmed = name.trim();
    const snapshot = captureCurrentToggleState();
    const presets = await getTogglePresetsForPreset(presetName);
    if (Object.hasOwn(presets, trimmed)) {
        toastr.warning(L.togglePresetNameExists);
        return;
    }
    await updateTogglePresets(storage => {
        Object.defineProperty(storage[presetName], trimmed, {
            value: snapshot, enumerable: true, writable: true, configurable: true,
        });
    });
    setActiveTogglePresetName(presetName, trimmed);
    saveFeatureSettings();
    await populateTogglePresetSelect(getActivePresetName());
    toastr.success(L.togglePresetCreated(trimmed));
}

async function renameTogglePreset() {
    const presetName = getActivePresetName();
    if (!presetName) return;
    const current = getActiveTogglePresetName(presetName);
    if (current === 'default') {
        toastr.warning(L.togglePresetCannotDeleteDefault);
        return;
    }
    const newName = prompt(L.togglePresetRename, current);
    if (!newName || !newName.trim() || newName.trim() === current) return;
    const trimmed = newName.trim();
    const presets = await getTogglePresetsForPreset(presetName);
    if (Object.hasOwn(presets, trimmed)) {
        toastr.warning(L.togglePresetNameExists);
        return;
    }
    await updateTogglePresets(storage => {
        Object.defineProperty(storage[presetName], trimmed, {
            value: storage[presetName][current], enumerable: true, writable: true, configurable: true,
        });
        delete storage[presetName][current];
    });
    setActiveTogglePresetName(presetName, trimmed);
    saveFeatureSettings();
    await populateTogglePresetSelect(getActivePresetName());
    toastr.success(L.togglePresetRenamed(current, trimmed));
}

async function deleteTogglePreset() {
    const presetName = getActivePresetName();
    if (!presetName) return;
    const current = getActiveTogglePresetName(presetName);
    if (current === 'default') {
        toastr.warning(L.togglePresetCannotDeleteDefault);
        return;
    }
    if (!confirm(L.togglePresetDeleteConfirm(current))) return;
    const presets = await getTogglePresetsForPreset(presetName);
    await updateTogglePresets(storage => { delete storage[presetName][current]; });
    setActiveTogglePresetName(presetName, 'default');
    saveFeatureSettings();
    await populateTogglePresetSelect(getActivePresetName());
    if (getActivePresetName() === presetName && presets['default']) {
        applyTogglePresetSnapshot(presets['default']);
    }
    toastr.success(L.togglePresetDeleted(current));
}

async function saveCurrentStateToTogglePreset() {
    const presetName = getActivePresetName();
    if (!presetName) return;
    const current = getActiveTogglePresetName(presetName);
    const snapshot = captureCurrentToggleState();
    await getTogglePresetsForPreset(presetName);
    await updateTogglePresets(storage => { storage[presetName][current] = snapshot; });
    toastr.success(L.togglePresetSaved(current === 'default' ? L.togglePresetDefault : current));
}

/**
 * 다른 프리셋의 토글 프리셋을 지금 프리셋 기준으로 옮겨 적는다. 이름이 겹치는 것과 default는 건너뛴다.
 * @param {Record<string, Record<string, boolean>>} sourcePresets - 원본 프리셋의 토글 프리셋들
 * @param {string[]} existingNames - 지금 프리셋에 이미 있는 토글 프리셋 이름
 * @param {Map<string, string>} idMap - 원본 identifier → 대상 identifier
 * @param {Set<string>} targetIds - 지금 프리셋의 identifier 전체
 * @returns {Record<string, Record<string, boolean>>}
 */
export function mapTogglePresetsForMove(sourcePresets, existingNames, idMap, targetIds) {
    const result = {};
    for (const name of Object.keys(sourcePresets || {})) {
        if (name === 'default' || existingNames.includes(name)) continue;
        const snapshot = sourcePresets[name];
        if (!snapshot || typeof snapshot !== 'object') continue;
        const mapped = {};
        for (const sourceId of Object.keys(snapshot)) {
            const targetId = idMap.get(sourceId) || (targetIds.has(sourceId) ? sourceId : '');
            if (targetId) mapped[targetId] = !!snapshot[sourceId];
        }
        Object.defineProperty(result, name, { value: mapped, enumerable: true, writable: true, configurable: true });
    }
    return result;
}

/**
 * 옮겨 적은 토글 프리셋을 지금 프리셋에 추가한다. 이미 있는 이름은 덮어쓰지 않는다.
 * @param {string} presetName
 * @param {Record<string, Record<string, boolean>>} entries
 * @returns {Promise<number>} 추가된 개수
 */
export async function importTogglePresets(presetName, entries) {
    if (!presetName) return 0;
    await getTogglePresetsForPreset(presetName);
    let added = 0;
    await updateTogglePresets(storage => {
        for (const name of Object.keys(entries)) {
            if (Object.hasOwn(storage[presetName], name)) continue;
            Object.defineProperty(storage[presetName], name, {
                value: entries[name], enumerable: true, writable: true, configurable: true,
            });
            added++;
        }
    });
    await populateTogglePresetSelect(presetName);
    return added;
}

// ========== Preset Rename / Delete ==========

/**
 * 프리셋 이름이 바뀌면 그 밑의 토글 프리셋을 새 이름으로 옮긴다. 새 이름에 이미 있는 조합은 덮어쓰지 않는다.
 * @param {Record<string, Record<string, object>>} storage
 * @param {string} oldName
 * @param {string} newName
 * @returns {boolean} 옮겼는지 여부
 */
export function moveTogglePresetEntry(storage, oldName, newName) {
    if (!oldName || !newName || oldName === newName || !Object.hasOwn(storage, oldName)) return false;
    const merged = Object.hasOwn(storage, newName) ? storage[newName] : {};
    for (const key of Object.keys(storage[oldName])) {
        // 새 이름 밑의 default는 방금 자동으로 생긴 것이므로 원래 것을 우선한다
        if (key !== 'default' && Object.hasOwn(merged, key)) continue;
        Object.defineProperty(merged, key, {
            value: storage[oldName][key], enumerable: true, writable: true, configurable: true,
        });
    }
    Object.defineProperty(storage, newName, { value: merged, enumerable: true, writable: true, configurable: true });
    delete storage[oldName];
    return true;
}

function moveActiveTogglePresetTracker(oldName, newName) {
    const tracker = getActiveTogglePresetTracker();
    if (!Object.hasOwn(tracker, oldName)) return;
    if (newName) tracker[newName] = tracker[oldName];
    delete tracker[oldName];
    saveFeatureSettings();
}

export async function onPresetRenamed(oldName, newName) {
    if (lastActivePreset === oldName) lastActivePreset = newName;
    knownPresetNames = new Set(getPresetNames());
    try {
        if (!Object.hasOwn(getTogglePresetsStorage(), oldName)) return;
        await updateTogglePresets(storage => { moveTogglePresetEntry(storage, oldName, newName); });
        moveActiveTogglePresetTracker(oldName, newName);
        await populateTogglePresetSelect(getActivePresetName());
    } catch (error) {
        reportToggleStorageError(error);
    }
}

export async function onPresetDeleted(name) {
    try {
        // 삭제가 실패했거나 같은 이름으로 다시 생긴 경우에는 지우지 않는다
        if (!name || getPresetNames().includes(name)) return;
        moveActiveTogglePresetTracker(name, '');
        if (!Object.hasOwn(getTogglePresetsStorage(), name)) return;
        await updateTogglePresets(storage => { delete storage[name]; });
    } catch (error) {
        reportToggleStorageError(error);
    }
}

// ========== Preset Duplicate ==========

let knownPresetNames = new Set();
let lastActivePreset = '';

export function initPresetTracking() {
    knownPresetNames = new Set(getPresetNames());
    lastActivePreset = getActivePresetName() || '';
}

/**
 * 두 프리셋의 프롬프트 ID가 거의 같으면 한쪽이 다른 쪽의 복제본이라고 본다.
 * @param {{prompts?: {identifier: string}[]}|null} a
 * @param {{prompts?: {identifier: string}[]}|null} b
 * @returns {boolean}
 */
export function isLikelyDuplicatePreset(a, b) {
    const idsA = new Set((a?.prompts || []).map(prompt => prompt?.identifier).filter(Boolean));
    const idsB = new Set((b?.prompts || []).map(prompt => prompt?.identifier).filter(Boolean));
    if (idsA.size === 0 || idsB.size === 0) return false;
    let shared = 0;
    for (const id of idsA) if (idsB.has(id)) shared++;
    return shared >= Math.max(idsA.size, idsB.size) * 0.8;
}

/**
 * 프리셋이 바뀔 때마다 부른다. 방금 새로 생긴 프리셋이 직전 프리셋의 복제본이면 토글 프리셋을 복사해 준다.
 * @param {string} presetName - 지금 선택된 프리셋
 */
export async function followPresetDuplicate(presetName) {
    const previous = lastActivePreset;
    const wasKnown = knownPresetNames.has(presetName);
    knownPresetNames = new Set(getPresetNames());
    lastActivePreset = presetName || '';
    if (!presetName || wasKnown || !previous || previous === presetName) return;
    try {
        const storage = getTogglePresetsStorage();
        if (Object.hasOwn(storage, presetName) || !Object.hasOwn(storage, previous)) return;
        const names = Object.keys(storage[previous]).filter(name => name !== 'default');
        if (names.length === 0) return;
        if (!isLikelyDuplicatePreset(getPresetByName(previous), getPresetByName(presetName))) return;

        const entries = {};
        for (const name of names) {
            Object.defineProperty(entries, name, {
                value: structuredClone(storage[previous][name]), enumerable: true, writable: true, configurable: true,
            });
        }
        const added = await importTogglePresets(presetName, entries);
        const active = getActiveTogglePresetName(previous);
        if (names.includes(active)) setActiveTogglePresetName(presetName, active);
        if (added > 0) toastr.info(L.togglePresetFollowedDuplicate(added, previous));
    } catch (error) {
        reportToggleStorageError(error);
    }
}

// ========== Leftover Cleanup ==========

/**
 * 프리셋이 지워졌거나 이름이 바뀌어 주인 없이 남은 토글 프리셋 묶음의 이름들.
 * @returns {string[]}
 */
export function listLeftoverTogglePresetOwners() {
    const presetNames = getPresetNames();
    return Object.keys(getTogglePresetsStorage()).filter(name => !presetNames.includes(name));
}

/** 주인 없이 남은 토글 프리셋을 골라서 지우는 창. */
export function showTogglePresetCleanupModal() {
    const owners = listLeftoverTogglePresetOwners();
    if (owners.length === 0) {
        toastr.info(L.togglePresetCleanupNone);
        return;
    }
    const storage = getTogglePresetsStorage();

    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay custom_preset_name_picker_overlay';
    const modal = document.createElement('div');
    modal.className = 'custom_preset_position_modal custom_preset_name_picker_modal custom_preset_bulk_toggle_modal';

    const positionModal = () => {
        modal.style.top = Math.max(10, (window.innerHeight - modal.offsetHeight) / 2) + 'px';
        modal.style.left = Math.max(10, (window.innerWidth - modal.offsetWidth) / 2) + 'px';
    };
    const removeModal = () => {
        window.removeEventListener('resize', positionModal);
        overlay.remove();
        modal.remove();
    };

    const title = document.createElement('h3');
    title.textContent = L.togglePresetCleanupTitle;
    title.style.marginBottom = '8px';

    const desc = document.createElement('p');
    desc.textContent = L.togglePresetCleanupDesc;
    desc.style.marginBottom = '10px';
    desc.style.opacity = '0.7';
    desc.style.fontSize = '0.9em';

    const list = document.createElement('div');
    list.className = 'custom_preset_group_member_list custom_preset_bulk_toggle_list';

    const picked = new Set();
    const checks = [];
    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'menu_button';
    const updateDelete = () => {
        deleteBtn.textContent = L.togglePresetCleanupDelete(picked.size);
        deleteBtn.disabled = picked.size === 0;
        deleteBtn.style.opacity = picked.size === 0 ? '0.5' : '';
    };

    for (const owner of owners) {
        const saved = Object.keys(storage[owner] || {}).filter(name => name !== 'default');
        const row = document.createElement('label');
        row.className = 'checkbox_label custom_preset_group_member';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.addEventListener('change', () => {
            if (check.checked) picked.add(owner);
            else picked.delete(owner);
            updateDelete();
        });
        checks.push({ check, owner });
        const nameSpan = document.createElement('span');
        nameSpan.className = 'custom_preset_group_member_name';
        nameSpan.textContent = owner;
        const info = document.createElement('span');
        info.className = 'custom_preset_group_member_others';
        info.textContent = saved.length > 0 ? saved.join(', ') : L.togglePresetCleanupDefaultOnly;
        row.appendChild(check);
        row.appendChild(nameSpan);
        row.appendChild(info);
        list.appendChild(row);
    }

    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_group_footer';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'menu_button';
    allBtn.textContent = L.togglePresetCleanupAll;
    allBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const turnOn = picked.size < owners.length;
        for (const { check, owner } of checks) {
            check.checked = turnOn;
            if (turnOn) picked.add(owner);
            else picked.delete(owner);
        }
        updateDelete();
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'menu_button';
    cancelBtn.textContent = L.cancel;
    cancelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });

    deleteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (picked.size === 0) return;
        if (!confirm(L.togglePresetCleanupConfirm(picked.size))) return;
        // 창을 띄운 뒤 같은 이름의 프리셋이 생겼으면 그 묶음은 건드리지 않는다
        const presetNames = getPresetNames();
        const targets = [...picked].filter(name => !presetNames.includes(name));
        deleteBtn.disabled = true;
        try {
            await updateTogglePresets(data => {
                for (const name of targets) delete data[name];
            });
            const tracker = getActiveTogglePresetTracker();
            for (const name of targets) delete tracker[name];
            saveFeatureSettings();
            removeModal();
            toastr.success(L.togglePresetCleanupDone(targets.length));
        } catch (error) {
            reportToggleStorageError(error);
            deleteBtn.disabled = false;
        }
    });

    btnRow.appendChild(allBtn);
    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(deleteBtn);

    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(list);
    modal.appendChild(btnRow);
    updateDelete();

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
}

// ========== Toggle Preset UI ==========

let populateRequest = 0;
export function populateTogglePresetSelect(presetName) {
    return populateTogglePresetSelectAsync(presetName).catch(reportToggleStorageError);
}

async function populateTogglePresetSelectAsync(presetName) {
    const request = ++populateRequest;
    const select = document.getElementById('custom_preset_toggle_preset_select');
    if (!select) return;
    select.innerHTML = '';
    if (!presetName) {
        const option = document.createElement('option');
        option.value = 'default';
        option.textContent = L.togglePresetDefault;
        select.appendChild(option);
        return;
    }
    const presets = await getTogglePresetsForPreset(presetName);
    if (request !== populateRequest) return;
    select.innerHTML = '';
    const active = getActiveTogglePresetName(presetName);
    const names = Object.keys(presets);
    const sorted = ['default', ...names.filter(n => n !== 'default').sort()];
    for (const name of sorted) {
        if (!presets[name]) continue;
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name === 'default' ? L.togglePresetDefault : name;
        if (name === active) option.selected = true;
        select.appendChild(option);
    }
}

async function onTogglePresetSelectChange() {
    const select = document.getElementById('custom_preset_toggle_preset_select');
    if (!select) return;
    const presetName = getActivePresetName();
    if (!presetName) return;
    await switchTogglePreset(presetName, select.value);
}

async function switchTogglePreset(presetName, toggleName) {
    const presets = await getTogglePresetsForPreset(presetName);
    if (getActivePresetName() !== presetName) return;
    setActiveTogglePresetName(presetName, toggleName);
    const snapshot = presets[toggleName];
    if (snapshot) {
        applyTogglePresetSnapshot(snapshot);
    }
    // Re-render prompt list using the panel's selected preset
    const panelSelect = document.getElementById('custom_preset_select');
    if (panelSelect) {
        renderPromptList(getPresetByName(panelSelect.value));
    }
}

// ========== Slash Command ==========

function listTogglePresetNames(presetName) {
    const storage = getTogglePresetsStorage();
    const names = Object.hasOwn(storage, presetName) ? Object.keys(storage[presetName]) : [];
    return ['default', ...names.filter(name => name !== 'default').sort()];
}

async function runTogglePresetCommand(_args, value) {
    const presetName = getActivePresetName();
    if (!presetName) return '';
    const wanted = String(value ?? '').trim();
    if (!wanted) return getActiveTogglePresetName(presetName);
    if (getFeatureSettings().showTogglePresetFeature === false) {
        toastr.warning(L.togglePresetCmdDisabled);
        return '';
    }
    try {
        await getTogglePresetsForPreset(presetName);
        const names = listTogglePresetNames(presetName);
        const loose = names.filter(name => name.toLowerCase() === wanted.toLowerCase());
        const target = names.includes(wanted) ? wanted : (loose.length === 1 ? loose[0] : '');
        if (!target) {
            toastr.warning(L.togglePresetCmdNotFound(wanted));
            return '';
        }
        await switchTogglePreset(presetName, target);
        await populateTogglePresetSelect(presetName);
        return target;
    } catch (error) {
        reportToggleStorageError(error);
        return '';
    }
}

export function registerTogglePresetCommand() {
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'togglepreset',
        callback: runTogglePresetCommand,
        returns: L.togglePresetCmdReturns,
        unnamedArgumentList: [
            SlashCommandArgument.fromProps({
                description: L.togglePresetCmdArg,
                typeList: [ARGUMENT_TYPE.STRING],
                isRequired: false,
                enumProvider: () => listTogglePresetNames(getActivePresetName()).map(name => new SlashCommandEnumValue(name)),
            }),
        ],
        helpString: L.togglePresetCmdHelp,
    }));
}

function handleToggleAction(action) {
    return async () => {
        const controls = [...document.querySelectorAll('#custom_preset_toggle_preset_section button, #custom_preset_toggle_preset_section select')];
        controls.forEach(control => { control.disabled = true; });
        try {
            await action();
        } catch (error) {
            reportToggleStorageError(error);
        } finally {
            controls.forEach(control => { control.disabled = false; });
        }
    };
}

export function createTogglePresetUI() {
    const section = document.createElement('div');
    section.id = 'custom_preset_toggle_preset_section';

    const label = document.createElement('label');
    label.textContent = L.togglePresetLabel;
    label.style.display = 'block';
    label.style.marginBottom = '5px';

    const row = document.createElement('div');
    row.className = 'custom_preset_toggle_preset_row';

    const select = document.createElement('select');
    select.id = 'custom_preset_toggle_preset_select';
    select.className = 'text_pole';
    select.addEventListener('change', handleToggleAction(onTogglePresetSelectChange));

    const saveBtn = document.createElement('button');
    saveBtn.className = 'menu_button';
    saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i>';
    saveBtn.title = L.togglePresetSave;
    saveBtn.addEventListener('click', handleToggleAction(saveCurrentStateToTogglePreset));

    const editBtn = document.createElement('button');
    editBtn.className = 'menu_button';
    editBtn.innerHTML = '<i class="fa-solid fa-pencil"></i>';
    editBtn.title = L.togglePresetRenameTitle;
    editBtn.addEventListener('click', handleToggleAction(renameTogglePreset));

    const addBtn = document.createElement('button');
    addBtn.className = 'menu_button';
    addBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
    addBtn.title = L.togglePresetNewTitle;
    addBtn.addEventListener('click', handleToggleAction(createTogglePreset));

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'menu_button';
    deleteBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
    deleteBtn.addEventListener('click', handleToggleAction(deleteTogglePreset));

    row.appendChild(select);
    row.appendChild(saveBtn);
    row.appendChild(editBtn);
    row.appendChild(addBtn);
    row.appendChild(deleteBtn);

    section.appendChild(label);
    section.appendChild(row);
    return section;
}
