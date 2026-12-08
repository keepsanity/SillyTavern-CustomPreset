// 프리셋 스냅샷. 지금 프리셋을 통째로 user/files에 복사해 두고, 필요할 때 그대로 되돌린다.
// 프리셋마다 하나만 두며 다시 저장하면 덮어쓴다.
import { getRequestHeaders } from '../../../../script.js';
import { getChatCompletionPreset, oai_settings, openai_setting_names, openai_settings } from '../../../openai.js';
import { jsonFileTransport } from './json-data-store.js';
import { getActivePresetName } from './preset-utils.js';
import { L } from './translations.js';

const FILE_PREFIX = 'SillyTavern-CustomPreset-snapshot-';

/**
 * 프리셋 이름을 파일명에 쓸 수 있는 16진수로 바꾼다. (파일 API는 영문/숫자/-/_만 받는다)
 * @param {string} text
 * @returns {string}
 */
export function hashPresetName(text) {
    const fnv1a = (seed) => {
        let hash = seed;
        for (let i = 0; i < text.length; i++) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193);
        }
        return (hash >>> 0).toString(16).padStart(8, '0');
    };
    return fnv1a(0x811c9dc5) + fnv1a(0x1b873593);
}

function fileNameFor(presetName) {
    return `${FILE_PREFIX}${hashPresetName(presetName)}.json`;
}

function transportFor(presetName) {
    return jsonFileTransport(fileNameFor(presetName), getRequestHeaders);
}

/**
 * 저장된 스냅샷 파일을 지운다. 프리셋 자체는 건드리지 않는다.
 * @param {string} presetName
 * @returns {Promise<void>}
 */
export async function deletePresetSnapshot(presetName) {
    // 해시가 겹친 다른 프리셋의 파일을 지우지 않도록 내 것인지 먼저 확인한다.
    if (!await readPresetSnapshot(presetName)) return;
    const response = await fetch('/api/files/delete', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({ path: `user/files/${fileNameFor(presetName)}` }),
    });
    if (!response.ok && response.status !== 404) throw new Error(`Snapshot delete failed: ${response.status}`);
}

/**
 * 저장된 스냅샷을 읽는다.
 * @param {string} presetName
 * @returns {Promise<{savedAt: number, preset: object}|null>} 없으면 null
 */
export async function readPresetSnapshot(presetName) {
    if (!presetName) return null;
    const saved = await transportFor(presetName).read();
    if (saved === null) return null;
    // 이름이 다르면 해시가 겹친 다른 프리셋의 스냅샷이므로 없는 것으로 본다.
    if (saved?.version !== 1 || saved.presetName !== presetName) return null;
    if (!saved.preset || typeof saved.preset !== 'object' || Array.isArray(saved.preset)) return null;
    return { savedAt: Number(saved.savedAt) || 0, preset: saved.preset };
}

/**
 * 지금 켜져 있는 프리셋의 현재 상태를 스냅샷으로 저장한다. (저장 안 한 수정분 포함)
 * @param {string} presetName
 * @returns {Promise<number>} 저장 시각
 */
export async function savePresetSnapshot(presetName) {
    if (!presetName || presetName !== oai_settings.preset_settings_openai) {
        throw new Error('Snapshot target is not the active preset');
    }
    const savedAt = Date.now();
    const preset = structuredClone(getChatCompletionPreset(oai_settings));
    const transport = transportFor(presetName);
    await transport.write({ version: 1, presetName, savedAt, preset });

    const verify = await transport.read();
    if (verify?.savedAt !== savedAt || JSON.stringify(verify.preset) !== JSON.stringify(preset)) {
        throw new Error('Snapshot verification failed');
    }
    return savedAt;
}

/**
 * 스냅샷으로 프리셋 파일을 덮어쓰고 화면에 다시 적용한다.
 * @param {string} presetName
 * @returns {Promise<void>}
 */
export async function restorePresetSnapshot(presetName) {
    const index = openai_setting_names[presetName];
    if (index === undefined || presetName !== oai_settings.preset_settings_openai) {
        throw new Error('Snapshot target is not the active preset');
    }
    const snapshot = await readPresetSnapshot(presetName);
    if (!snapshot) throw new Error('Snapshot not found');

    const response = await fetch('/api/presets/save', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({ apiId: 'openai', name: presetName, preset: snapshot.preset }),
    });
    if (!response.ok) throw new Error(`Preset save failed: ${response.status}`);

    openai_settings[index] = structuredClone(snapshot.preset);
    $('#settings_preset_openai').val(String(index)).trigger('change');
}

/** 스냅샷 창: 마지막 저장 시각을 보여주고 저장/불러오기를 한다. */
export function showPresetSnapshotModal() {
    const presetName = getActivePresetName();
    if (!presetName) {
        toastr.warning(L.snapshotNoPreset);
        return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'custom_preset_position_modal_overlay';

    const modal = document.createElement('div');
    modal.className = 'custom_preset_position_modal custom_preset_snapshot_modal';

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
    title.textContent = L.snapshotTitle;
    title.style.marginBottom = '8px';

    const desc = document.createElement('p');
    desc.textContent = L.snapshotDesc;
    desc.style.marginBottom = '10px';
    desc.style.opacity = '0.7';
    desc.style.fontSize = '0.9em';
    desc.style.whiteSpace = 'pre-line';

    const row = document.createElement('div');
    row.className = 'custom_preset_snapshot_row';

    const status = document.createElement('div');
    status.className = 'custom_preset_snapshot_status';

    const nameLine = document.createElement('div');
    nameLine.className = 'custom_preset_snapshot_preset_name';
    nameLine.textContent = presetName;

    const timeLine = document.createElement('div');
    timeLine.style.opacity = '0.7';

    status.appendChild(nameLine);
    status.appendChild(timeLine);

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'menu_button';
    saveBtn.innerHTML = `<i class="fa-solid fa-camera"></i> ${L.snapshotSave}`;

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'menu_button';
    restoreBtn.innerHTML = `<i class="fa-solid fa-clock-rotate-left"></i> ${L.snapshotRestore}`;

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'menu_button';
    deleteBtn.innerHTML = `<i class="fa-solid fa-trash"></i> ${L.snapshotDelete}`;

    let savedAt = 0;
    const formatTime = (time) => new Date(time).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const renderStatus = () => {
        timeLine.textContent = savedAt ? L.snapshotSavedAt(formatTime(savedAt)) : L.snapshotNone;
        for (const button of [restoreBtn, deleteBtn]) {
            button.disabled = !savedAt;
            button.style.opacity = savedAt ? '' : '0.5';
        }
    };
    const reportError = (error) => {
        console.error('[CustomPreset] Snapshot:', error);
        toastr.error(L.snapshotFailed);
    };

    renderStatus();
    readPresetSnapshot(presetName)
        .then((snapshot) => {
            savedAt = snapshot?.savedAt || 0;
            renderStatus();
        })
        .catch(reportError);

    saveBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (savedAt && !confirm(L.snapshotOverwriteConfirm(formatTime(savedAt)))) return;
        try {
            savedAt = await savePresetSnapshot(presetName);
            renderStatus();
            toastr.success(L.snapshotSaved);
        } catch (error) {
            reportError(error);
        }
    });

    restoreBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!savedAt || !confirm(L.snapshotRestoreConfirm(formatTime(savedAt)))) return;
        try {
            await restorePresetSnapshot(presetName);
            removeModal();
            toastr.success(L.snapshotRestored);
        } catch (error) {
            reportError(error);
        }
    });

    deleteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!savedAt || !confirm(L.snapshotDeleteConfirm(formatTime(savedAt)))) return;
        try {
            await deletePresetSnapshot(presetName);
            savedAt = 0;
            renderStatus();
            toastr.success(L.snapshotDeleted);
        } catch (error) {
            reportError(error);
        }
    });

    row.appendChild(status);
    row.appendChild(saveBtn);
    row.appendChild(restoreBtn);
    row.appendChild(deleteBtn);

    const btnRow = document.createElement('div');
    btnRow.className = 'custom_preset_group_footer';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'menu_button';
    closeBtn.textContent = L.snapshotClose;
    closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeModal();
    });
    btnRow.appendChild(closeBtn);

    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(row);
    modal.appendChild(btnRow);

    // ST의 바깥클릭 처리로 이벤트가 새지 않게 막는다.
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
