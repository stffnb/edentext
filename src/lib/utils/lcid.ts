// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { NO_LANGUAGE } from '../storage/documentLanguage';

// The language numbers RTF names languages by (\lang, \langfe, \deflang), each with its tag.
// A language's first entry stands for its bare tag ('de').
const TAGS: Record<number, string> = {
  1025: 'ar-SA', 1026: 'bg-BG', 1027: 'ca-ES', 1028: 'zh-TW', 1029: 'cs-CZ', 1030: 'da-DK', 1031: 'de-DE', 1032: 'el-GR',
  1033: 'en-US', 1035: 'fi-FI', 1036: 'fr-FR', 1037: 'he-IL', 1038: 'hu-HU', 1039: 'is-IS', 1040: 'it-IT', 1041: 'ja-JP',
  1042: 'ko-KR', 1043: 'nl-NL', 1044: 'nb-NO', 1045: 'pl-PL', 1046: 'pt-BR', 1047: 'rm-CH', 1048: 'ro-RO', 1049: 'ru-RU',
  1050: 'hr-HR', 1051: 'sk-SK', 1052: 'sq-AL', 1053: 'sv-SE', 1054: 'th-TH', 1055: 'tr-TR', 1056: 'ur-PK', 1057: 'id-ID',
  1058: 'uk-UA', 1059: 'be-BY', 1060: 'sl-SI', 1061: 'et-EE', 1062: 'lv-LV', 1063: 'lt-LT', 1065: 'fa-IR', 1066: 'vi-VN',
  1067: 'hy-AM', 1068: 'az-Latn-AZ', 1069: 'eu-ES', 1070: 'hsb-DE', 1071: 'mk-MK', 1078: 'af-ZA', 1079: 'ka-GE', 1080: 'fo-FO',
  1081: 'hi-IN', 1082: 'mt-MT', 1083: 'se-NO', 1086: 'ms-MY', 1087: 'kk-KZ', 1088: 'ky-KG', 1089: 'sw-KE', 1091: 'uz-Latn-UZ',
  1093: 'bn-IN', 1094: 'pa-IN', 1095: 'gu-IN', 1096: 'or-IN', 1097: 'ta-IN', 1098: 'te-IN', 1099: 'kn-IN', 1100: 'ml-IN',
  1101: 'as-IN', 1102: 'mr-IN', 1103: 'sa-IN', 1104: 'mn-MN', 1106: 'cy-GB', 1107: 'km-KH', 1108: 'lo-LA', 1110: 'gl-ES',
  1115: 'si-LK', 1118: 'am-ET', 1121: 'ne-NP', 1134: 'lb-LU', 1150: 'br-FR', 1154: 'oc-FR', 1169: 'gd-GB',
  2052: 'zh-CN', 2055: 'de-CH', 2057: 'en-GB', 2058: 'es-MX', 2060: 'fr-BE', 2064: 'it-CH', 2067: 'nl-BE', 2068: 'nn-NO',
  2070: 'pt-PT', 2077: 'sv-FI', 2108: 'ga-IE', 2117: 'bn-BD', 3073: 'ar-EG', 3076: 'zh-HK', 3079: 'de-AT', 3081: 'en-AU',
  3082: 'es-ES', 3084: 'fr-CA', 4100: 'zh-SG', 4103: 'de-LU', 4105: 'en-CA', 4108: 'fr-CH', 4122: 'hr-BA', 5127: 'de-LI',
  5129: 'en-NZ', 5132: 'fr-LU', 5146: 'bs-Latn-BA', 6153: 'en-IE', 7177: 'en-ZA', 8202: 'es-VE', 9226: 'es-CO', 9242: 'sr-Latn-RS',
  10250: 'es-PE', 10266: 'sr-Cyrl-RS', 11274: 'es-AR', 13322: 'es-CL', 14337: 'ar-AE', 16393: 'en-IN',
};
/** "No language", text no spelling check reads. */
const NONE = 1024;
const PLAIN: Record<string, number> = { zh: 2052, es: 3082, no: 1044, sr: 10266, 'sr-RS': 10266, 'bs-BA': 5146, 'az-AZ': 1068, 'uz-UZ': 1091 };
const NUMBERS = new Map<string, number>([[NO_LANGUAGE, NONE]]);
for (const [n, tag] of Object.entries(TAGS)) {
  NUMBERS.set(tag, +n);
  const plain = tag.split('-')[0];
  if (!NUMBERS.has(plain)) NUMBERS.set(plain, PLAIN[plain] ?? +n);
}
for (const [tag, n] of Object.entries(PLAIN)) NUMBERS.set(tag, n);

/** A tag's language number, or null for one the format has none for. */
export const lcidOf = (tag: unknown): number | null => (typeof tag === 'string' && NUMBERS.get(tag)) || null;

/** A language number's tag, or null for an unknown one. */
export const tagOfLcid = (n: number): string | null => (n === NONE ? NO_LANGUAGE : TAGS[n] ?? null);
