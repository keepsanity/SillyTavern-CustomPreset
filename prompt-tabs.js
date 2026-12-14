// 프롬프트 수정창을 '프롬프트 / 설정' 탭으로 나눈다. 칸은 옮기지 않고 보이는 것만 바꾼다.
import { getFeatureSettings } from './settings-store.js';
import { L } from './translations.js';

const BAR_ID = 'custom_preset_edit_tabs';

function getForm() {
    return document.querySelector('#completion_prompt_manager_popup_edit .completion_prompt_manager_popup_entry_form');
}

function setTab(form, tab) {
    form.dataset.cpTab = tab;
    for (const button of form.querySelectorAll(`#${BAR_ID} button`)) {
        button.classList.toggle('active', button.dataset.tab === tab);
    }
}

function buildBar(form) {
    const bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.className = 'custom_preset_edit_tabs';
    for (const [tab, label] of [['prompt', L.editTabPrompt], ['settings', L.editTabSettings]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'menu_button';
        button.dataset.tab = tab;
        button.textContent = label;
        button.addEventListener('click', (e) => {
            e.preventDefault();
            setTab(form, tab);
        });
        bar.appendChild(button);
    }
    return bar;
}

// 이름과 본문이 든 칸은 프롬프트 탭, 나머지는 설정 탭. 아래 버튼 줄은 항상 보인다.
function markPanes(form, bar) {
    const textarea = form.querySelector('#completion_prompt_manager_popup_entry_form_prompt');
    const nameInput = form.querySelector('#completion_prompt_manager_popup_entry_form_name');
    for (const child of form.children) {
        if (child === bar || child.classList.contains('completion_prompt_manager_popup_entry_form_footer')) continue;
        if (textarea && child.contains(textarea)) {
            child.dataset.cpPane = 'prompt';
        } else if (nameInput && child.contains(nameInput)) {
            delete child.dataset.cpPane;
            for (const cell of child.children) cell.dataset.cpPane = cell.contains(nameInput) ? 'prompt' : 'settings';
        } else {
            child.dataset.cpPane = 'settings';
        }
    }
}

const FORBID_ID = 'completion_prompt_manager_forbid_overrides_block';
const FORBID_HOME_ID = 'custom_preset_forbid_home';

// '재정의 금지'는 설정이라 탭을 쓸 때는 본문 줄에서 설정 탭으로 옮긴다. 탭을 끄면 제자리로 돌린다.
function placeForbidBlock(form, tabbed) {
    const block = document.getElementById(FORBID_ID);
    if (!block) return;
    const home = document.getElementById(FORBID_HOME_ID);
    if (!tabbed) {
        if (home) {
            home.replaceWith(block);
        }
        return;
    }
    if (home) return;
    const promptPane = block.closest('.completion_prompt_manager_popup_entry_form > *');
    if (!promptPane) return;
    const marker = document.createElement('span');
    marker.id = FORBID_HOME_ID;
    marker.hidden = true;
    block.replaceWith(marker);
    form.insertBefore(block, promptPane);
}

export function ensurePromptEditTabs() {
    const form = getForm();
    if (!form) return;
    let bar = document.getElementById(BAR_ID);
    if (getFeatureSettings().showPromptEditTabs === false) {
        bar?.remove();
        form.classList.remove('custom_preset_tabbed');
        placeForbidBlock(form, false);
        return;
    }
    placeForbidBlock(form, true);
    if (!bar) {
        bar = buildBar(form);
        form.insertBefore(bar, form.firstElementChild);
    }
    form.classList.add('custom_preset_tabbed');
    markPanes(form, bar);
    setTab(form, 'prompt');
}
