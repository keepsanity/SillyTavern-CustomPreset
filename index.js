// 확장 진입점. 초기화 순서와 ST 이벤트 구독만 담당한다.
// 실제 기능은 전부 기능별 모듈에 있고, 이 파일은 그것들을 조립하기만 한다.
//
// 레이어 구조 (아래에서 위로, import는 항상 위 -> 아래 한 방향)
//   L0  constants / translations / settings-store / preset-utils / shared
//   L1  keyword-trigger, quick-toggle, toggle-preset, linked-preset, capture,
//       translate, preview-intercept, prompt-position, prompt-list
//   L2  customizer-panel, prompt-popup, settings-ui
//   L3  index.js (이 파일)
// 아래 레이어가 위를 부르면 순환이 생기므로 하지 않는다.
import { eventSource, event_types } from '../../../../script.js';
import { initTranslationStorage } from './translation-storage.js';
import { initPromptHistoryStorage, onPromptHistoryPresetDeleted, onPromptHistoryPresetRenamed } from './prompt-history.js';
import { EXTENSION_NAME } from './constants.js';
import { initToggleStorage } from './toggle-storage.js';
import { getActivePresetName } from './preset-utils.js';
import { ensureKeywordTriggerPatch } from './keyword-trigger.js';
import { ensureQuickToggleCollapseButton, ensureQuickTogglePopupControls, renderQuickToggleButtons } from './quick-toggle.js';
import { followPresetDuplicate, initPresetTracking, onPresetDeleted, onPresetRenamed, populateTogglePresetSelect, reapplyActiveTogglePreset, registerTogglePresetCommand } from './toggle-preset.js';
import { applyLinkedPresetForChat, createLinkedPresetMenuItem } from './linked-preset.js';
import { ensureCodeBlockCaptureButtons, hideCaptureMenu, hideSelectionCaptureButton } from './capture.js';
import { bindInterceptListeners, createPromptInterceptMenuItem, observePromptManagerHeader, onPromptManagerRendered, updatePromptInterceptMenuState } from './preview-intercept.js';
import { createUI, isCustomizerPanelOpen, populatePresetSelect } from './customizer-panel.js';
import { observePromptPopupChanges } from './prompt-popup.js';
import { applyTranslatedNamesToList, onTranslationPresetDeleted, onTranslationPresetRenamed } from './translate.js';
import { applyFeatureVisibility, createExtensionSettingsMenu } from './settings-ui.js';

/**
 * Initialize the extension
 */
async function init() {
    console.log(`[${EXTENSION_NAME}] Initializing...`);

    // Wait for SillyTavern to be ready
    if (typeof SillyTavern === 'undefined' || !SillyTavern.getContext) {
        console.warn(`[${EXTENSION_NAME}] SillyTavern not ready, retrying in 500ms...`);
        setTimeout(init, 500);
        return;
    }

    // Wait for DOM to be ready
    let attempts = 0;
    const maxAttempts = 20;

    while (attempts < maxAttempts) {
        if (document.getElementById('completion_prompt_manager')) {
            break;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
        attempts++;
    }

    if (!document.getElementById('completion_prompt_manager')) {
        console.warn(`[${EXTENSION_NAME}] completion_prompt_manager not found after waiting`);
        return;
    }

    try {
        const missing = [await initToggleStorage(), await initTranslationStorage(), await initPromptHistoryStorage()].some(r => r?.missing);
        if (missing) {
            toastr.warning('저장된 토글 프리셋/번역 파일이 없어 빈 상태로 시작합니다. 백업이 있으면 user/files 폴더에 넣고 새로고침하세요.', 'Custom Preset');
        }
    } catch (error) {
        console.error('[CustomPreset] Storage initialization failed:', error);
        toastr.error('프리셋 데이터 파일을 불러오지 못했습니다. 파일 및 연결을 확인한 뒤 새로고침해 주세요.', 'Custom Preset');
        return;
    }

    createUI();
    createExtensionSettingsMenu();
    createLinkedPresetMenuItem();
    // createPromptPreviewMenuItem(); // 조립(dry-run) 미리보기 — 일단 비활성화, 인터셉트만 사용
    createPromptInterceptMenuItem();
    bindInterceptListeners();
    updatePromptInterceptMenuState();
    onPromptManagerRendered(applyTranslatedNamesToList);
    observePromptManagerHeader();
    applyTranslatedNamesToList();
    ensureQuickTogglePopupControls();
    observePromptPopupChanges();
    ensureKeywordTriggerPatch();
    ensureQuickToggleCollapseButton();
    applyFeatureVisibility();
    renderQuickToggleButtons();
    populateTogglePresetSelect(getActivePresetName());
    // 재시작 시 커넥션/프리셋 재적용으로 토글이 프리셋 원본으로 덮여쓰이는 경우 대비
    reapplyActiveTogglePreset(getActivePresetName());
    registerTogglePresetCommand();
    initPresetTracking();

    eventSource.on(event_types.OAI_PRESET_CHANGED_AFTER, async () => {
        if (isCustomizerPanelOpen()) populatePresetSelect();
        const presetName = getActivePresetName();
        // 복제로 새로 생긴 프리셋이면 원본의 토글 프리셋을 먼저 복사해 둔다
        await followPresetDuplicate(presetName);
        populateTogglePresetSelect(presetName);
        reapplyActiveTogglePreset(presetName);
        renderQuickToggleButtons();
    });

    // 토글 프리셋은 프리셋 이름으로 저장되므로 이름 변경·삭제를 따라간다 (구버전 ST에는 이벤트가 없다)
    if (event_types.PRESET_RENAMED) {
        eventSource.on(event_types.PRESET_RENAMED, (data) => {
            if (data?.apiId !== 'openai') return;
            onPresetRenamed(data.oldName, data.newName);
            onPromptHistoryPresetRenamed(data.oldName, data.newName);
            onTranslationPresetRenamed(data.oldName, data.newName);
        });
    }
    if (event_types.PRESET_DELETED) {
        eventSource.on(event_types.PRESET_DELETED, (data) => {
            if (data?.apiId !== 'openai') return;
            onPresetDeleted(data.name);
            onPromptHistoryPresetDeleted(data.name);
            onTranslationPresetDeleted(data.name);
        });
    }

    eventSource.on(event_types.CHAT_CHANGED, () => {
        renderQuickToggleButtons();
        applyLinkedPresetForChat();
        hideSelectionCaptureButton();
        hideCaptureMenu();
        ensureCodeBlockCaptureButtons();
    });

    console.log(`[${EXTENSION_NAME}] Initialized successfully`);
}

// Initialize when jQuery is ready
jQuery(async () => {
    await init();
});
