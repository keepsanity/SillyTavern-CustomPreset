// 확장 설정 서랍 UI와 기능별 표시/숨김.
// 최상위 레이어라 각 기능 모듈을 부르지만, 기능 쪽은 이 모듈을 import하지 않는다.
import { applyCaptureFeatureState } from './capture.js';
import { EXTENSION_NAME, KEYWORD_TRIGGER_DEFAULT_DEPTH, KEYWORD_TRIGGER_MAX_DEPTH } from './constants.js';
import { closeCustomizerPanel } from './customizer-panel.js';
import { ensureKeywordTriggerControls, getGlobalKeywordScanDepth, loadKeywordTriggerFormForPrompt, updateKeywordTriggerSummary } from './keyword-trigger.js';
import { ensurePromptManagerPreviewButton, interceptEnabled, setInterceptEnabled } from './preview-intercept.js';
import { loadQuickToggleFormForPrompt } from './prompt-popup.js';
import { ensurePromptSearchControls } from './prompt-search.js';
import { isQuickToggleGroupFeatureEnabled, renderQuickToggleButtons } from './quick-toggle.js';
import { getFeatureSettings, saveFeatureSettings } from './settings-store.js';
import { showTogglePresetCleanupModal } from './toggle-preset.js';
import { applyTranslatedNamesToList, getGoogleTargetLanguage, isVertexTranslationProfile } from './translate.js';
import { L } from './translations.js';

export function createExtensionSettingsMenu() {
    if (document.getElementById('custom_preset_settings_container')) return;

    const settingsRoot = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!settingsRoot) return;

    const settings = getFeatureSettings();
    const container = document.createElement('div');
    container.id = 'custom_preset_settings_container';
    container.className = 'extension_container custom_preset_settings';

    const drawer = document.createElement('div');
    drawer.className = 'inline-drawer';

    const drawerHeader = document.createElement('div');
    drawerHeader.className = 'inline-drawer-toggle inline-drawer-header';

    const headerTitle = document.createElement('b');
    headerTitle.textContent = L.customPresetManager;

    const headerIcon = document.createElement('div');
    headerIcon.className = 'inline-drawer-icon fa-solid fa-circle-chevron-down down interactable';
    headerIcon.tabIndex = 0;
    headerIcon.setAttribute('role', 'button');

    drawerHeader.appendChild(headerTitle);
    drawerHeader.appendChild(headerIcon);

    const drawerContent = document.createElement('div');
    drawerContent.className = 'inline-drawer-content';

    const row1 = document.createElement('label');
    row1.className = 'checkbox_label';
    row1.setAttribute('for', 'custom_preset_show_customizer_btn');
    const toggleCustomizer = document.createElement('input');
    toggleCustomizer.id = 'custom_preset_show_customizer_btn';
    toggleCustomizer.type = 'checkbox';
    toggleCustomizer.className = 'extension_enabled';
    toggleCustomizer.checked = settings.showPresetCustomizerButton !== false;
    const text1 = document.createElement('span');
    text1.innerHTML = `<strong>${L.showPresetCustomizeBtn}</strong>`;
    row1.appendChild(toggleCustomizer);
    row1.appendChild(text1);

    const note1 = document.createElement('small');
    note1.className = 'notes';
    note1.textContent = L.showPresetCustomizeBtnNote;

    const separator = document.createElement('hr');
    separator.className = 'm-t-1 m-b-1';

    const row2 = document.createElement('label');
    row2.className = 'checkbox_label';
    row2.setAttribute('for', 'custom_preset_show_quick_toggle_feature');
    const toggleQuickFeature = document.createElement('input');
    toggleQuickFeature.id = 'custom_preset_show_quick_toggle_feature';
    toggleQuickFeature.type = 'checkbox';
    toggleQuickFeature.className = 'extension_enabled';
    toggleQuickFeature.checked = settings.showQuickPromptToggleFeature !== false;
    const text2 = document.createElement('span');
    text2.innerHTML = `<strong>${L.showQuickToggle}</strong>`;
    row2.appendChild(toggleQuickFeature);
    row2.appendChild(text2);

    const note2 = document.createElement('small');
    note2.className = 'notes';
    note2.textContent = L.showQuickToggleNote;

    const row3 = document.createElement('label');
    row3.className = 'checkbox_label';
    row3.setAttribute('for', 'custom_preset_show_quick_toggle_collapse_feature');
    const toggleQuickCollapseFeature = document.createElement('input');
    toggleQuickCollapseFeature.id = 'custom_preset_show_quick_toggle_collapse_feature';
    toggleQuickCollapseFeature.type = 'checkbox';
    toggleQuickCollapseFeature.className = 'extension_enabled';
    toggleQuickCollapseFeature.checked = settings.showQuickPromptToggleCollapseFeature !== false;
    const text3 = document.createElement('span');
    text3.innerHTML = `<strong>${L.enableCollapseToggle}</strong>`;
    row3.appendChild(toggleQuickCollapseFeature);
    row3.appendChild(text3);

    const note3 = document.createElement('small');
    note3.className = 'notes';
    note3.textContent = L.enableCollapseToggleNote;

    toggleCustomizer.addEventListener('change', () => {
        settings.showPresetCustomizerButton = !!toggleCustomizer.checked;
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    toggleQuickFeature.addEventListener('change', () => {
        settings.showQuickPromptToggleFeature = !!toggleQuickFeature.checked;
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    toggleQuickCollapseFeature.addEventListener('change', () => {
        settings.showQuickPromptToggleCollapseFeature = !!toggleQuickCollapseFeature.checked;
        if (!settings.showQuickPromptToggleCollapseFeature) {
            settings.quickPromptToggleBarCollapsed = false;
        }
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    const rowGroup = document.createElement('label');
    rowGroup.className = 'checkbox_label';
    rowGroup.setAttribute('for', 'custom_preset_show_quick_toggle_group_feature');
    const toggleGroupFeature = document.createElement('input');
    toggleGroupFeature.id = 'custom_preset_show_quick_toggle_group_feature';
    toggleGroupFeature.type = 'checkbox';
    toggleGroupFeature.className = 'extension_enabled';
    toggleGroupFeature.checked = settings.showQuickToggleGroupFeature === true;
    const textGroup = document.createElement('span');
    textGroup.innerHTML = `<strong>${L.enableToggleGroup}</strong>`;
    rowGroup.appendChild(toggleGroupFeature);
    rowGroup.appendChild(textGroup);

    const noteGroup = document.createElement('small');
    noteGroup.className = 'notes';
    noteGroup.textContent = L.enableToggleGroupNote;

    toggleGroupFeature.addEventListener('change', () => {
        settings.showQuickToggleGroupFeature = !!toggleGroupFeature.checked;
        saveFeatureSettings();
        applyFeatureVisibility();
        // 프롬프트 편집창이 열려 있으면 고급 안내 문구를 즉시 반영한다.
        loadQuickToggleFormForPrompt(document.getElementById('completion_prompt_manager_popup_entry_form_save')?.dataset.pmPrompt);
    });

    const rowSnapshot = document.createElement('label');
    rowSnapshot.className = 'checkbox_label';
    rowSnapshot.setAttribute('for', 'custom_preset_show_snapshot_feature');
    const snapshotFeature = document.createElement('input');
    snapshotFeature.id = 'custom_preset_show_snapshot_feature';
    snapshotFeature.type = 'checkbox';
    snapshotFeature.className = 'extension_enabled';
    snapshotFeature.checked = settings.showPresetSnapshotFeature !== false;
    const textSnapshot = document.createElement('span');
    textSnapshot.innerHTML = `<strong>${L.enableSnapshot}</strong>`;
    rowSnapshot.appendChild(snapshotFeature);
    rowSnapshot.appendChild(textSnapshot);

    const noteSnapshot = document.createElement('small');
    noteSnapshot.className = 'notes';
    noteSnapshot.textContent = L.enableSnapshotNote;

    snapshotFeature.addEventListener('change', () => {
        settings.showPresetSnapshotFeature = !!snapshotFeature.checked;
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    const row4 = document.createElement('label');
    row4.className = 'checkbox_label';
    row4.setAttribute('for', 'custom_preset_show_position_feature');
    const togglePosition = document.createElement('input');
    togglePosition.id = 'custom_preset_show_position_feature';
    togglePosition.type = 'checkbox';
    togglePosition.className = 'extension_enabled';
    togglePosition.checked = settings.showPromptPositionFeature !== false;
    const text4 = document.createElement('span');
    text4.innerHTML = `<strong>${L.enablePositionSelect}</strong>`;
    row4.appendChild(togglePosition);
    row4.appendChild(text4);

    const note4 = document.createElement('small');
    note4.className = 'notes';
    note4.textContent = L.enablePositionSelectNote;

    togglePosition.addEventListener('change', () => {
        settings.showPromptPositionFeature = !!togglePosition.checked;
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    const rowSearch = document.createElement('label');
    rowSearch.className = 'checkbox_label';
    rowSearch.setAttribute('for', 'custom_preset_show_prompt_search_feature');
    const togglePromptSearch = document.createElement('input');
    togglePromptSearch.id = 'custom_preset_show_prompt_search_feature';
    togglePromptSearch.type = 'checkbox';
    togglePromptSearch.className = 'extension_enabled';
    togglePromptSearch.checked = settings.showPromptSearchFeature !== false;
    const textSearch = document.createElement('span');
    textSearch.innerHTML = `<strong>${L.enablePromptSearch}</strong>`;
    rowSearch.appendChild(togglePromptSearch);
    rowSearch.appendChild(textSearch);

    const noteSearch = document.createElement('small');
    noteSearch.className = 'notes';
    noteSearch.textContent = L.enablePromptSearchNote;

    togglePromptSearch.addEventListener('change', () => {
        settings.showPromptSearchFeature = !!togglePromptSearch.checked;
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    const row5 = document.createElement('label');
    row5.className = 'checkbox_label';
    row5.setAttribute('for', 'custom_preset_show_toggle_preset_feature');
    const toggleTogglePreset = document.createElement('input');
    toggleTogglePreset.id = 'custom_preset_show_toggle_preset_feature';
    toggleTogglePreset.type = 'checkbox';
    toggleTogglePreset.className = 'extension_enabled';
    toggleTogglePreset.checked = settings.showTogglePresetFeature !== false;
    const text5 = document.createElement('span');
    text5.innerHTML = `<strong>${L.enableTogglePreset}</strong>`;
    row5.appendChild(toggleTogglePreset);
    row5.appendChild(text5);

    const note5 = document.createElement('small');
    note5.className = 'notes';
    note5.textContent = L.enableTogglePresetNote;

    const cleanupBtn = document.createElement('div');
    cleanupBtn.className = 'menu_button menu_button_icon';
    cleanupBtn.innerHTML = '<i class="fa-solid fa-broom"></i>';
    cleanupBtn.append(' ' + L.togglePresetCleanupButton);
    cleanupBtn.addEventListener('click', () => showTogglePresetCleanupModal());

    toggleTogglePreset.addEventListener('change', () => {
        settings.showTogglePresetFeature = !!toggleTogglePreset.checked;
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    const row6 = document.createElement('label');
    row6.className = 'checkbox_label';
    row6.setAttribute('for', 'custom_preset_show_linked_preset_feature');
    const toggleLinkedPreset = document.createElement('input');
    toggleLinkedPreset.id = 'custom_preset_show_linked_preset_feature';
    toggleLinkedPreset.type = 'checkbox';
    toggleLinkedPreset.className = 'extension_enabled';
    toggleLinkedPreset.checked = settings.showLinkedPresetFeature !== false;
    const text6 = document.createElement('span');
    text6.innerHTML = `<strong>${L.enableLinkedPreset}</strong>`;
    row6.appendChild(toggleLinkedPreset);
    row6.appendChild(text6);

    const note6 = document.createElement('small');
    note6.className = 'notes';
    note6.textContent = L.enableLinkedPresetNote;

    toggleLinkedPreset.addEventListener('change', () => {
        settings.showLinkedPresetFeature = !!toggleLinkedPreset.checked;
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    const row7 = document.createElement('label');
    row7.className = 'checkbox_label';
    row7.setAttribute('for', 'custom_preset_auto_save');
    const toggleAutoSave = document.createElement('input');
    toggleAutoSave.id = 'custom_preset_auto_save';
    toggleAutoSave.type = 'checkbox';
    toggleAutoSave.className = 'extension_enabled';
    toggleAutoSave.checked = !!settings.autoSavePreset;
    const text7 = document.createElement('span');
    text7.innerHTML = `<strong>${L.enableAutoSave}</strong>`;
    row7.appendChild(toggleAutoSave);
    row7.appendChild(text7);

    const note7 = document.createElement('small');
    note7.className = 'notes';
    note7.textContent = L.enableAutoSaveNote;

    toggleAutoSave.addEventListener('change', () => {
        settings.autoSavePreset = !!toggleAutoSave.checked;
        saveFeatureSettings();
    });

    const row8 = document.createElement('label');
    row8.className = 'checkbox_label';
    row8.setAttribute('for', 'custom_preset_auto_connect');
    const toggleAutoConnect = document.createElement('input');
    toggleAutoConnect.id = 'custom_preset_auto_connect';
    toggleAutoConnect.type = 'checkbox';
    toggleAutoConnect.className = 'extension_enabled';
    toggleAutoConnect.checked = settings.autoConnectPrompt !== false;
    const text8 = document.createElement('span');
    text8.innerHTML = `<strong>${L.enableAutoConnect}</strong>`;
    row8.appendChild(toggleAutoConnect);
    row8.appendChild(text8);

    const note8 = document.createElement('small');
    note8.className = 'notes';
    note8.textContent = L.enableAutoConnectNote;

    toggleAutoConnect.addEventListener('change', () => {
        settings.autoConnectPrompt = !!toggleAutoConnect.checked;
        saveFeatureSettings();
    });

    const rowPreview = document.createElement('label');
    rowPreview.className = 'checkbox_label';
    rowPreview.setAttribute('for', 'custom_preset_show_prompt_preview');
    const togglePromptPreview = document.createElement('input');
    togglePromptPreview.id = 'custom_preset_show_prompt_preview';
    togglePromptPreview.type = 'checkbox';
    togglePromptPreview.className = 'extension_enabled';
    togglePromptPreview.checked = settings.showPromptPreviewFeature !== false;
    const textPreview = document.createElement('span');
    textPreview.innerHTML = `<strong>${L.enablePromptPreview}</strong>`;
    rowPreview.appendChild(togglePromptPreview);
    rowPreview.appendChild(textPreview);

    const notePreview = document.createElement('small');
    notePreview.className = 'notes';
    notePreview.textContent = L.enablePromptPreviewNote;

    togglePromptPreview.addEventListener('change', () => {
        settings.showPromptPreviewFeature = !!togglePromptPreview.checked;
        if (!settings.showPromptPreviewFeature && interceptEnabled) {
            setInterceptEnabled(false);
        }
        saveFeatureSettings();
        applyFeatureVisibility();
    });

    // Keyword trigger section
    const keywordSeparator = document.createElement('hr');
    keywordSeparator.className = 'm-t-1 m-b-1';

    const rowKeyword = document.createElement('label');
    rowKeyword.className = 'checkbox_label';
    rowKeyword.setAttribute('for', 'custom_preset_show_keyword_trigger');
    const toggleKeyword = document.createElement('input');
    toggleKeyword.id = 'custom_preset_show_keyword_trigger';
    toggleKeyword.type = 'checkbox';
    toggleKeyword.className = 'extension_enabled';
    toggleKeyword.checked = settings.showKeywordTriggerFeature === true;
    const textKeyword = document.createElement('span');
    textKeyword.innerHTML = `<strong>${L.enableKeywordTrigger}</strong>`;
    rowKeyword.appendChild(toggleKeyword);
    rowKeyword.appendChild(textKeyword);

    const noteKeyword = document.createElement('small');
    noteKeyword.className = 'notes';
    noteKeyword.textContent = L.enableKeywordTriggerNote;

    const keywordSubBlock = document.createElement('div');
    keywordSubBlock.style.marginLeft = '18px';

    const keywordDepthLabel = document.createElement('label');
    keywordDepthLabel.setAttribute('for', 'custom_preset_keyword_scan_depth');
    keywordDepthLabel.textContent = L.keywordTriggerGlobalDepth;
    keywordDepthLabel.style.display = 'block';
    keywordDepthLabel.style.marginTop = '5px';

    const keywordDepthInput = document.createElement('input');
    keywordDepthInput.id = 'custom_preset_keyword_scan_depth';
    keywordDepthInput.type = 'number';
    keywordDepthInput.className = 'text_pole';
    keywordDepthInput.min = '1';
    keywordDepthInput.max = String(KEYWORD_TRIGGER_MAX_DEPTH);
    keywordDepthInput.style.width = '80px';
    keywordDepthInput.value = String(getGlobalKeywordScanDepth());

    const keywordDepthNote = document.createElement('small');
    keywordDepthNote.className = 'notes';
    keywordDepthNote.textContent = L.keywordTriggerGlobalDepthNote;
    keywordDepthNote.style.display = 'block';
    keywordDepthNote.style.margin = '2px 0 6px';

    keywordDepthInput.addEventListener('change', () => {
        const parsed = Number(keywordDepthInput.value);
        settings.keywordTriggerScanDepth = Number.isFinite(parsed) && parsed >= 1
            ? Math.min(Math.floor(parsed), KEYWORD_TRIGGER_MAX_DEPTH)
            : KEYWORD_TRIGGER_DEFAULT_DEPTH;
        keywordDepthInput.value = String(settings.keywordTriggerScanDepth);
        saveFeatureSettings();
        updateKeywordTriggerSummary();
    });

    keywordSubBlock.appendChild(keywordDepthLabel);
    keywordSubBlock.appendChild(keywordDepthNote);
    keywordSubBlock.appendChild(keywordDepthInput);
    keywordSubBlock.style.display = settings.showKeywordTriggerFeature === true ? '' : 'none';

    toggleKeyword.addEventListener('change', () => {
        settings.showKeywordTriggerFeature = !!toggleKeyword.checked;
        saveFeatureSettings();
        keywordSubBlock.style.display = settings.showKeywordTriggerFeature ? '' : 'none';
        applyFeatureVisibility();
        // 프롬프트 편집창이 열려 있으면 "키워드" 옵션 선택 상태를 즉시 되돌려준다.
        loadKeywordTriggerFormForPrompt(document.getElementById('completion_prompt_manager_popup_entry_form_save')?.dataset.pmPrompt);
    });

    // Prompt capture section
    const captureSeparator = document.createElement('hr');
    captureSeparator.className = 'm-t-1 m-b-1';

    const rowCapture = document.createElement('label');
    rowCapture.className = 'checkbox_label';
    rowCapture.setAttribute('for', 'custom_preset_show_prompt_capture');
    const togglePromptCapture = document.createElement('input');
    togglePromptCapture.id = 'custom_preset_show_prompt_capture';
    togglePromptCapture.type = 'checkbox';
    togglePromptCapture.className = 'extension_enabled';
    togglePromptCapture.checked = settings.showPromptCaptureFeature === true;
    const textCapture = document.createElement('span');
    textCapture.innerHTML = `<strong>${L.enablePromptCapture}</strong>`;
    rowCapture.appendChild(togglePromptCapture);
    rowCapture.appendChild(textCapture);

    const noteCapture = document.createElement('small');
    noteCapture.className = 'notes';
    noteCapture.textContent = L.enablePromptCaptureNote;

    const captureSubBlock = document.createElement('div');
    captureSubBlock.style.marginLeft = '18px';

    const makeCaptureSubOption = (id, labelText, noteText, key, defaultOn) => {
        const row = document.createElement('label');
        row.className = 'checkbox_label';
        row.setAttribute('for', id);
        const input = document.createElement('input');
        input.id = id;
        input.type = 'checkbox';
        input.className = 'extension_enabled';
        input.checked = defaultOn ? settings[key] !== false : settings[key] === true;
        const label = document.createElement('span');
        label.textContent = labelText;
        row.appendChild(input);
        row.appendChild(label);

        const note = document.createElement('small');
        note.className = 'notes';
        note.textContent = noteText;

        input.addEventListener('change', () => {
            settings[key] = !!input.checked;
            saveFeatureSettings();
            applyCaptureFeatureState();
        });

        captureSubBlock.appendChild(row);
        captureSubBlock.appendChild(note);
    };

    makeCaptureSubOption('custom_preset_capture_codeblock', L.captureFromCodeBlock, L.captureFromCodeBlockNote, 'promptCaptureFromCodeBlock', true);
    makeCaptureSubOption('custom_preset_capture_selection', L.captureFromSelection, L.captureFromSelectionNote, 'promptCaptureFromSelection', true);
    makeCaptureSubOption('custom_preset_capture_macro', L.captureMacroDefault, L.captureMacroDefaultNote, 'promptCaptureMacroDefault', true);

    captureSubBlock.style.display = settings.showPromptCaptureFeature === true ? '' : 'none';

    togglePromptCapture.addEventListener('change', () => {
        settings.showPromptCaptureFeature = !!togglePromptCapture.checked;
        saveFeatureSettings();
        captureSubBlock.style.display = settings.showPromptCaptureFeature ? '' : 'none';
        applyCaptureFeatureState();
    });

    // Translation feature section
    const translationSeparator = document.createElement('hr');
    translationSeparator.className = 'm-t-1 m-b-1';

    const row9 = document.createElement('label');
    row9.className = 'checkbox_label';
    row9.setAttribute('for', 'custom_preset_show_translate_feature');
    const toggleTranslate = document.createElement('input');
    toggleTranslate.id = 'custom_preset_show_translate_feature';
    toggleTranslate.type = 'checkbox';
    toggleTranslate.className = 'extension_enabled';
    toggleTranslate.checked = !!settings.showTranslateFeature;
    const text9 = document.createElement('span');
    text9.innerHTML = `<strong>${L.enableTranslate}</strong>`;
    row9.appendChild(toggleTranslate);
    row9.appendChild(text9);

    const note9 = document.createElement('small');
    note9.className = 'notes';
    note9.textContent = L.enableTranslateNote;

    toggleTranslate.addEventListener('change', () => {
        settings.showTranslateFeature = !!toggleTranslate.checked;
        saveFeatureSettings();
        syncTranslationSub();
        applyFeatureVisibility();
    });

    // 번역 하위 옵션: 기능이 꺼지면 전부, 구글 번역이면 프로필·프롬프트 칸을 숨긴다
    const syncTranslationSub = () => {
        const on = !!settings.showTranslateFeature;
        const google = settings.translationProvider === 'google';
        const show = (node, visible, shown = '') => { node.style.display = visible ? shown : 'none'; };
        show(translationProviderBlock, on);
        show(translationGoogleBlock, on && google);
        show(translationProfileLabel, on && !google, 'block');
        show(translationProfileSelect, on && !google);
        show(translationProfileNote, on && !google);
        show(translationVertexBlock, on && !google && isVertexTranslationProfile());
        show(translationTemplateLabel, on && !google, 'block');
        show(translationTemplateArea, on && !google);
        show(translationTemplateNote, on && !google);
        show(translationViewBlock, on);
    };

    const translationProviderBlock = document.createElement('div');
    const translationProviderLabel = document.createElement('label');
    translationProviderLabel.setAttribute('for', 'custom_preset_translation_provider');
    translationProviderLabel.innerHTML = `<strong>${L.translationProvider}</strong>`;
    translationProviderLabel.style.display = 'block';
    translationProviderLabel.style.marginBottom = '4px';
    const translationProviderSelect = document.createElement('select');
    translationProviderSelect.id = 'custom_preset_translation_provider';
    translationProviderSelect.className = 'text_pole';
    for (const [value, text] of [['profile', L.translationProviderProfile], ['google', L.translationProviderGoogle]]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        translationProviderSelect.appendChild(option);
    }
    translationProviderSelect.value = settings.translationProvider === 'google' ? 'google' : 'profile';
    translationProviderSelect.addEventListener('change', () => {
        settings.translationProvider = translationProviderSelect.value;
        saveFeatureSettings();
        syncTranslationSub();
    });
    translationProviderBlock.append(translationProviderLabel, translationProviderSelect);

    const translationGoogleBlock = document.createElement('div');
    translationGoogleBlock.style.marginTop = '10px';
    const translationGoogleLabel = document.createElement('label');
    translationGoogleLabel.setAttribute('for', 'custom_preset_translation_google_lang');
    translationGoogleLabel.innerHTML = `<strong>${L.translationGoogleLang}</strong>`;
    translationGoogleLabel.style.display = 'block';
    translationGoogleLabel.style.marginBottom = '4px';
    const translationGoogleInput = document.createElement('input');
    translationGoogleInput.id = 'custom_preset_translation_google_lang';
    translationGoogleInput.type = 'text';
    translationGoogleInput.className = 'text_pole';
    translationGoogleInput.style.width = '100px';
    translationGoogleInput.placeholder = getGoogleTargetLanguage();
    translationGoogleInput.value = settings.translationGoogleLang || '';
    translationGoogleInput.addEventListener('input', () => {
        settings.translationGoogleLang = translationGoogleInput.value.trim();
        saveFeatureSettings();
    });
    const translationGoogleNote = document.createElement('small');
    translationGoogleNote.className = 'notes';
    translationGoogleNote.style.display = 'block';
    translationGoogleNote.style.marginTop = '4px';
    translationGoogleNote.textContent = L.translationGoogleNote;
    translationGoogleBlock.append(translationGoogleLabel, translationGoogleInput, translationGoogleNote);

    const translationViewBlock = document.createElement('div');
    translationViewBlock.style.marginTop = '10px';
    const translationViewLabel = document.createElement('label');
    translationViewLabel.setAttribute('for', 'custom_preset_translation_view_mode');
    translationViewLabel.innerHTML = `<strong>${L.translationViewMode}</strong>`;
    translationViewLabel.style.display = 'block';
    translationViewLabel.style.marginBottom = '4px';
    const translationViewSelect = document.createElement('select');
    translationViewSelect.id = 'custom_preset_translation_view_mode';
    translationViewSelect.className = 'text_pole';
    for (const [value, text] of [['modal', L.translationViewModal], ['inline', L.translationViewInline]]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        translationViewSelect.appendChild(option);
    }
    translationViewSelect.value = settings.translationViewMode === 'inline' ? 'inline' : 'modal';
    translationViewSelect.addEventListener('change', () => {
        settings.translationViewMode = translationViewSelect.value;
        saveFeatureSettings();
    });
    translationViewBlock.append(translationViewLabel, translationViewSelect);

    // 체크박스 한 줄짜리 옵션
    const makeToggleRow = (id, key, label, note) => {
        const row = document.createElement('label');
        row.className = 'checkbox_label';
        row.setAttribute('for', id);
        const input = document.createElement('input');
        input.id = id;
        input.type = 'checkbox';
        input.className = 'extension_enabled';
        input.checked = settings[key] !== false;
        const text = document.createElement('span');
        text.innerHTML = `<strong>${label}</strong>`;
        row.append(input, text);
        const small = document.createElement('small');
        small.className = 'notes';
        small.textContent = note;
        input.addEventListener('change', () => {
            settings[key] = !!input.checked;
            saveFeatureSettings();
        });
        return [row, small];
    };
    const editRows = [
        ...makeToggleRow('custom_preset_show_edit_tabs', 'showPromptEditTabs', L.enableEditTabs, L.enableEditTabsNote),
        ...makeToggleRow('custom_preset_show_prompt_history', 'showPromptHistoryFeature', L.enablePromptHistory, L.enablePromptHistoryNote),
        ...makeToggleRow('custom_preset_auto_prompt_history', 'autoPromptHistory', L.autoPromptHistory, L.autoPromptHistoryNote),
    ];

    const translationProfileLabel = document.createElement('label');
    translationProfileLabel.setAttribute('for', 'custom_preset_translation_profile');
    translationProfileLabel.innerHTML = `<strong>${L.translationProfile}</strong>`;
    translationProfileLabel.style.display = 'block';
    translationProfileLabel.style.marginBottom = '4px';

    const translationProfileSelect = document.createElement('select');
    translationProfileSelect.id = 'custom_preset_translation_profile';
    translationProfileSelect.className = 'text_pole';

    const translationProfileNote = document.createElement('small');
    translationProfileNote.className = 'notes';
    translationProfileNote.textContent = L.translationProfileNote;

    // 번역 프로필이 Vertex AI일 때만 보이는 방식 선택
    const translationVertexBlock = document.createElement('div');
    translationVertexBlock.style.marginTop = '10px';
    const translationVertexLabel = document.createElement('label');
    translationVertexLabel.setAttribute('for', 'custom_preset_translation_vertex_mode');
    translationVertexLabel.innerHTML = `<strong>${L.translationVertexMode}</strong>`;
    translationVertexLabel.style.display = 'block';
    translationVertexLabel.style.marginBottom = '4px';
    const translationVertexSelect = document.createElement('select');
    translationVertexSelect.id = 'custom_preset_translation_vertex_mode';
    translationVertexSelect.className = 'text_pole';
    for (const [value, text] of [['', L.translationVertexFollow], ['express', 'Express'], ['full', 'Full']]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        translationVertexSelect.appendChild(option);
    }
    translationVertexSelect.value = ['express', 'full'].includes(settings.translationVertexAuthMode) ? settings.translationVertexAuthMode : '';
    translationVertexSelect.addEventListener('change', () => {
        settings.translationVertexAuthMode = translationVertexSelect.value;
        saveFeatureSettings();
    });
    const translationVertexNote = document.createElement('small');
    translationVertexNote.className = 'notes';
    translationVertexNote.style.display = 'block';
    translationVertexNote.style.marginTop = '4px';
    translationVertexNote.textContent = L.translationVertexNote;
    translationVertexBlock.append(translationVertexLabel, translationVertexSelect, translationVertexNote);

    const translationTemplateLabel = document.createElement('label');
    translationTemplateLabel.setAttribute('for', 'custom_preset_translation_template');
    translationTemplateLabel.innerHTML = `<strong>${L.translationPromptTemplate}</strong>`;
    translationTemplateLabel.style.display = 'block';
    translationTemplateLabel.style.marginTop = '10px';
    translationTemplateLabel.style.marginBottom = '4px';

    const translationTemplateArea = document.createElement('textarea');
    translationTemplateArea.id = 'custom_preset_translation_template';
    translationTemplateArea.className = 'text_pole';
    translationTemplateArea.rows = 4;
    if (typeof settings.translationPromptTemplate !== 'string' || settings.translationPromptTemplate === '') {
        settings.translationPromptTemplate = L.translationDefault;
        saveFeatureSettings();
    }
    translationTemplateArea.value = settings.translationPromptTemplate;
    translationTemplateArea.addEventListener('input', () => {
        settings.translationPromptTemplate = translationTemplateArea.value;
        saveFeatureSettings();
    });

    const translationTemplateNote = document.createElement('small');
    translationTemplateNote.className = 'notes';
    translationTemplateNote.textContent = L.translationPromptTemplateNote;

    // 비슷한 설정끼리 탭으로 묶는다
    const autoTranslateRows = makeToggleRow('custom_preset_auto_translate', 'autoTranslateOnSave', L.autoTranslateOnSave, L.autoTranslateOnSaveNote);
    const nameTranslateRows = makeToggleRow('custom_preset_translate_names', 'translatePromptNames', L.translatePromptNames, L.translatePromptNamesNote);
    nameTranslateRows[0].querySelector('input').addEventListener('change', applyTranslatedNamesToList);
    const nameListRows = makeToggleRow('custom_preset_translated_names_in_list', 'showTranslatedNamesInList', L.showTranslatedNamesInList, L.showTranslatedNamesInListNote);
    nameListRows[0].querySelector('input').addEventListener('change', applyTranslatedNamesToList);
    const settingTabs = [
        ['toggle', L.settingsTabToggle, [row2, note2, row3, note3, rowGroup, noteGroup, row5, note5, cleanupBtn]],
        ['prompt', L.settingsTabPrompt, [
            row4, note4, rowSearch, noteSearch, ...editRows, row8, note8,
            rowKeyword, noteKeyword, keywordSubBlock, rowCapture, noteCapture, captureSubBlock,
        ]],
        ['preset', L.settingsTabPreset, [row1, note1, rowSnapshot, noteSnapshot, row6, note6, row7, note7, rowPreview, notePreview]],
        ['translate', L.settingsTabTranslate, [
            row9, note9, translationProviderBlock, translationGoogleBlock,
            translationProfileLabel, translationProfileSelect, translationProfileNote, translationVertexBlock,
            translationTemplateLabel, translationTemplateArea, translationTemplateNote,
            translationViewBlock, ...nameTranslateRows, ...nameListRows, ...autoTranslateRows,
        ]],
    ];
    const settingTabBar = document.createElement('div');
    settingTabBar.className = 'custom_preset_settings_tabs';
    drawerContent.appendChild(settingTabBar);
    const showSettingTab = (active) => {
        for (const button of settingTabBar.children) button.classList.toggle('active', button.dataset.tab === active);
        for (const pane of drawerContent.querySelectorAll('.custom_preset_settings_pane')) {
            pane.classList.toggle('active', pane.dataset.tab === active);
        }
    };
    for (const [tab, label, nodes] of settingTabs) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'menu_button';
        button.dataset.tab = tab;
        button.textContent = label;
        button.addEventListener('click', () => showSettingTab(tab));
        settingTabBar.appendChild(button);

        const pane = document.createElement('div');
        pane.className = 'custom_preset_settings_pane';
        pane.dataset.tab = tab;
        for (const node of nodes) pane.appendChild(node);
        groupSettingCards(pane);
        drawerContent.appendChild(pane);
    }
    showSettingTab('toggle');
    drawer.appendChild(drawerHeader);
    drawer.appendChild(drawerContent);
    container.appendChild(drawer);
    settingsRoot.appendChild(container);

    // Initialize Connection Profile dropdown
    try {
        const context = (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) ? SillyTavern.getContext() : null;
        if (context?.ConnectionManagerRequestService) {
            context.ConnectionManagerRequestService.handleDropdown(
                '#custom_preset_translation_profile',
                settings.translationProfileId || '',
                (profile) => {
                    settings.translationProfileId = profile?.id ?? '';
                    saveFeatureSettings();
                    syncTranslationSub();
                },
            );
        }
    } catch (e) {
        console.warn('[CustomPreset] Connection Manager not available:', e);
    }

    syncTranslationSub();
}

// 체크박스 줄과 그 설명·하위 옵션을 카드 하나로 묶는다. 구분선은 카드 간격이 대신한다.
function groupSettingCards(root) {
    let card = null;
    for (const node of Array.from(root.children)) {
        if (node.tagName === 'HR') {
            node.remove();
            card = null;
            continue;
        }
        if (node.matches('label.checkbox_label')) {
            card = document.createElement('div');
            card.className = 'custom_preset_setting_card';
            root.insertBefore(card, node);
        }
        if (card) card.appendChild(node);
    }
}

export function applyFeatureVisibility() {
    const settings = getFeatureSettings();
    const customizerBtn = document.getElementById('custom_preset_toggle_btn');
    const panel = document.getElementById('custom_preset_panel');

    if (customizerBtn) {
        customizerBtn.style.display = settings.showPresetCustomizerButton !== false ? '' : 'none';
    }

    if (settings.showPresetCustomizerButton === false && panel) {
        closeCustomizerPanel();
    }

    const quickBlock = document.getElementById('custom_preset_quick_toggle_block');
    if (quickBlock) {
        quickBlock.style.display = settings.showQuickPromptToggleFeature !== false ? '' : 'none';
    }

    const positionBlock = document.getElementById('custom_preset_position_block');
    if (positionBlock) {
        positionBlock.style.display = settings.showPromptPositionFeature !== false ? '' : 'none';
    }

    ensurePromptSearchControls();

    // 이 함수는 마지막에 renderQuickToggleButtons()를 부른다.
    // 키워드 쪽에서 예외가 나면 그 뒤가 전부 안 돌아 엉뚱한 기능이 사라지므로 격리한다.
    try {
        ensureKeywordTriggerControls();
        updateKeywordTriggerSummary();
    } catch (e) {
        console.error(`[${EXTENSION_NAME}] keyword trigger UI failed`, e);
    }

    const togglePresetSection = document.getElementById('custom_preset_toggle_preset_section');
    if (togglePresetSection) {
        togglePresetSection.style.display = settings.showTogglePresetFeature !== false ? '' : 'none';
    }

    const toggleGroupSection = document.getElementById('custom_preset_toggle_group_section');
    if (toggleGroupSection) {
        // 토글 관리와 스냅샷 버튼이 한 줄을 같이 쓴다. 둘 다 꺼졌을 때만 줄을 숨긴다.
        const showManage = isQuickToggleGroupFeatureEnabled();
        const showSnapshot = settings.showPresetSnapshotFeature !== false;
        const showBatch = !!settings.showTranslateFeature;
        toggleGroupSection.style.display = showManage || showSnapshot || showBatch ? '' : 'none';
        const batchBtn = document.getElementById('custom_preset_batch_translate_btn');
        if (batchBtn) batchBtn.style.display = showBatch ? '' : 'none';
        const manageBtn = document.getElementById('custom_preset_toggle_group_manage_btn');
        if (manageBtn) manageBtn.style.display = showManage ? '' : 'none';
        const moveBtn = document.getElementById('custom_preset_toggle_move_btn');
        if (moveBtn) moveBtn.style.display = showManage ? '' : 'none';
        const snapshotBtn = document.getElementById('custom_preset_snapshot_btn');
        if (snapshotBtn) {
            snapshotBtn.style.display = showSnapshot ? '' : 'none';
            snapshotBtn.style.flex = showManage ? '' : '1 1 auto';
        }
    }

    const linkedPresetMenuItem = document.getElementById('custom_preset_linked_preset_menu_item');
    if (linkedPresetMenuItem) {
        linkedPresetMenuItem.style.display = settings.showLinkedPresetFeature !== false ? '' : 'none';
    }

    const promptPreviewMenuItem = document.getElementById('custom_preset_prompt_preview_menu_item');
    if (promptPreviewMenuItem) {
        promptPreviewMenuItem.style.display = settings.showPromptPreviewFeature !== false ? '' : 'none';
    }

    const promptInterceptMenuItem = document.getElementById('custom_preset_prompt_intercept_menu_item');
    if (promptInterceptMenuItem) {
        promptInterceptMenuItem.style.display = settings.showPromptPreviewFeature !== false ? '' : 'none';
    }

    ensurePromptManagerPreviewButton();
    applyCaptureFeatureState();

    if (settings.showQuickPromptToggleCollapseFeature === false && settings.quickPromptToggleBarCollapsed) {
        settings.quickPromptToggleBarCollapsed = false;
        saveFeatureSettings();
    }

    renderQuickToggleButtons();
}
