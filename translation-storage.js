// 번역 저장소. 프리셋 이름 -> 프롬프트 ID -> 번역 항목. 빈 이름('')은 어느 프리셋에도 속하지 않는 공용 묶음이다.
import { getRequestHeaders } from '../../../../script.js';
import { getFeatureSettings, saveFeatureSettings } from './settings-store.js';
import { createJsonDataStore, jsonFileTransport } from './json-data-store.js';

export const SHARED_TRANSLATIONS = '';

const isEntry = value => !!value && typeof value.original === 'string' && typeof value.translated === 'string';
const isBucket = value => value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.values(value).every(isEntry);

// 예전 형식은 프롬프트 ID가 바로 최상위에 있었다
export function isFlatTranslations(data) {
    return Object.values(data).some(isEntry);
}

// 예전 형식의 항목을 전부 공용 묶음으로 옮긴다
export function moveFlatTranslationsToShared(data) {
    const shared = {};
    for (const key of Object.keys(data)) {
        if (!isEntry(data[key])) continue;
        Object.defineProperty(shared, key, { value: data[key], enumerable: true, writable: true, configurable: true });
        delete data[key];
    }
    const existing = Object.hasOwn(data, SHARED_TRANSLATIONS) ? data[SHARED_TRANSLATIONS] : {};
    Object.defineProperty(data, SHARED_TRANSLATIONS, {
        value: { ...shared, ...existing }, enumerable: true, writable: true, configurable: true,
    });
}

let store;
export async function initTranslationStorage() {
    store = createJsonDataStore({
        settings: getFeatureSettings(), key: 'translations', empty: {},
        validate: value => value !== null && typeof value === 'object' && !Array.isArray(value)
            && Object.values(value).every(item => isEntry(item) || isBucket(item)),
        merge: (file, legacy) => ({ ...file, ...legacy }),
        saveSettings: saveFeatureSettings,
        ...jsonFileTransport('SillyTavern-CustomPreset-translations.json', getRequestHeaders),
    });
    const result = await store.init();
    if (isFlatTranslations(store.get())) await store.update(moveFlatTranslationsToShared);
    return result;
}
export function getStoredTranslations() { return store.get(); }
export function updateStoredTranslations(edit) { return store.update(edit); }
