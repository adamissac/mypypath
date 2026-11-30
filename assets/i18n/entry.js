import registry from './languages.json';
import english from './en.json';
import { startI18n } from './runtime.js';
import { startLanguagePicker } from './picker.js';
import { startMachineTranslation } from './machine-translate.js';

const bootstrap = window.PyPathI18nConfig || { registry, english, pageContent: true };
window.PyPathI18nConfig = bootstrap;
startI18n(bootstrap);
startLanguagePicker();
startMachineTranslation();
