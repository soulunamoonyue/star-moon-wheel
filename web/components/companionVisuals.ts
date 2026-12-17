import type {
  BanterMood,
  CompanionAction,
  CompanionExpression,
  CompanionPreset,
  CompanionRuntimeConfig,
} from '../../shared/types';

export const EXPRESSION_META: {
  key: CompanionExpression;
  label: string;
  emoji: string;
}[] = [
  { key: 'smile', label: '自然微笑', emoji: '😊' },
  { key: 'calm', label: '平静', emoji: '😌' },
  { key: 'surprised', label: '惊讶', emoji: '😲' },
  { key: 'shy', label: '害羞', emoji: '😳' },
  { key: 'pout', label: '鼓腮', emoji: '😤' },
  { key: 'laugh', label: '闭眼轻笑', emoji: '😄' },
  { key: 'serious', label: '认真', emoji: '🧐' },
  { key: 'aggrieved', label: '委屈', emoji: '🥺' },
];

export const ACTION_META: {
  key: CompanionAction;
  label: string;
  fxEmoji: string;
}[] = [
  { key: 'idle', label: '轻松呼吸', fxEmoji: '✨' },
  { key: 'bounce', label: '雀跃跳动', fxEmoji: '🌟' },
  { key: 'giggle', label: '轻笑晃动', fxEmoji: '♪' },
  { key: 'blush', label: '微醺心动', fxEmoji: '💗' },
  { key: 'shock', label: '震惊一颤', fxEmoji: '⁉️' },
  { key: 'pout_shake', label: '鼓腮赌气', fxEmoji: '💢' },
  { key: 'smug_nod', label: '自信轻点', fxEmoji: '✨' },
  { key: 'sigh', label: '委屈叹气', fxEmoji: '💧' },
];

export function moodFallbackExpression(mood: BanterMood): CompanionExpression {
  switch (mood) {
    case 'smug':
      return 'laugh';
    case 'salty':
      return 'aggrieved';
    case 'sweet':
      return 'shy';
    case 'shocked':
      return 'surprised';
    case 'teasing':
      return 'smile';
    default:
      return 'calm';
  }
}

export function moodFallbackAction(mood: BanterMood): CompanionAction {
  switch (mood) {
    case 'smug':
      return 'smug_nod';
    case 'salty':
      return 'sigh';
    case 'sweet':
      return 'blush';
    case 'shocked':
      return 'shock';
    case 'teasing':
      return 'giggle';
    default:
      return 'idle';
  }
}

export function resolveCompanionImage(
  companion:
    | Pick<CompanionPreset, 'avatarUrl' | 'portraitUrl' | 'expressions'>
    | Pick<CompanionRuntimeConfig, 'avatarUrl' | 'portraitUrl' | 'expressions'>
    | undefined,
  expression?: CompanionExpression,
  preferFullPortrait = false,
): string | undefined {
  if (!companion) return undefined;
  if (preferFullPortrait && companion.portraitUrl) {
    return companion.portraitUrl;
  }
  if (expression && companion.expressions?.[expression]) {
    return companion.expressions[expression];
  }
  return (
    companion.expressions?.smile ||
    companion.expressions?.calm ||
    companion.avatarUrl ||
    companion.portraitUrl
  );
}

export function expressionLabel(expr?: CompanionExpression): string {
  if (!expr) return '';
  return EXPRESSION_META.find((e) => e.key === expr)?.label ?? expr;
}

export function actionLabel(action?: CompanionAction): string {
  if (!action) return '';
  return ACTION_META.find((a) => a.key === action)?.label ?? action;
}

export function actionFxEmoji(action?: CompanionAction): string {
  if (!action) return '✨';
  return ACTION_META.find((a) => a.key === action)?.fxEmoji ?? '✨';
}
