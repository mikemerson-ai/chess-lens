import type { MoveClassification, PhaseGrade } from '../types/chess';

export interface ClassificationMeta {
  key: MoveClassification;
  label: string;
  symbol: string;
  color: string;
  bgColor: string;
  textColor: string;
  order: number;
}

export const CLASSIFICATION_LIST: ClassificationMeta[] = [
  {
    key: 'brilliant',
    label: 'Brilliant',
    symbol: '!!',
    color: '#26c2a3',
    bgColor: '#1bada6',
    textColor: '#ffffff',
    order: 0,
  },
  {
    key: 'great',
    label: 'Great',
    symbol: '!',
    color: '#5c8bb0',
    bgColor: '#5c8bb0',
    textColor: '#ffffff',
    order: 1,
  },
  {
    key: 'book',
    label: 'Book',
    symbol: 'B',
    color: '#d5a47d',
    bgColor: '#a88865',
    textColor: '#ffffff',
    order: 2,
  },
  {
    key: 'best',
    label: 'Best',
    symbol: '★',
    color: '#96bc4b',
    bgColor: '#81b64c',
    textColor: '#ffffff',
    order: 3,
  },
  {
    key: 'excellent',
    label: 'Excellent',
    symbol: '✓',
    color: '#96bc4b',
    bgColor: '#96bc4b',
    textColor: '#ffffff',
    order: 4,
  },
  {
    key: 'good',
    label: 'Good',
    symbol: '✓',
    color: '#96af8b',
    bgColor: '#7fa650',
    textColor: '#ffffff',
    order: 5,
  },
  {
    key: 'inaccuracy',
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#f7c631',
    bgColor: '#f0c15c',
    textColor: '#262421',
    order: 6,
  },
  {
    key: 'mistake',
    label: 'Mistake',
    symbol: '?',
    color: '#e58f2a',
    bgColor: '#e6912c',
    textColor: '#ffffff',
    order: 7,
  },
  {
    key: 'miss',
    label: 'Miss',
    symbol: '×',
    color: '#ff7769',
    bgColor: '#ee6b5b',
    textColor: '#ffffff',
    order: 8,
  },
  {
    key: 'blunder',
    label: 'Blunder',
    symbol: '??',
    color: '#ca3431',
    bgColor: '#ca3431',
    textColor: '#ffffff',
    order: 9,
  },
];

export const CLASSIFICATION_MAP: Record<MoveClassification, ClassificationMeta> =
  CLASSIFICATION_LIST.reduce(
    (acc, item) => {
      acc[item.key] = item;
      return acc;
    },
    {} as Record<MoveClassification, ClassificationMeta>,
  );

export const PHASE_GRADE_META: Record<
  PhaseGrade,
  { label: string; color: string; bg: string; symbol: string }
> = {
  excellent: { label: 'Strong', color: '#ffffff', bg: '#81b64c', symbol: '★' },
  good: { label: 'Solid', color: '#ffffff', bg: '#96af8b', symbol: '✓' },
  okay: { label: 'Mixed', color: '#262421', bg: '#f0c15c', symbol: '?!' },
  'needs-work': { label: 'Focus', color: '#ffffff', bg: '#e6912c', symbol: '?' },
};

export const BOARD_THEMES = {
  'classic-green': {
    label: 'Tournament Green',
    light: '#ebecd0',
    dark: '#779556',
    highlightLight: '#f5f682',
    highlightDark: '#b9ca43',
  },
  'sage-paper': {
    label: 'Sage Paper',
    light: '#efe8d8',
    dark: '#7d9f85',
    highlightLight: '#ebe299',
    highlightDark: '#b3b963',
  },
  walnut: {
    label: 'Classic Walnut',
    light: '#f0d9b5',
    dark: '#b58863',
    highlightLight: '#f7ec74',
    highlightDark: '#dac34b',
  },
  slate: {
    label: 'Modern Slate',
    light: '#dee3e6',
    dark: '#8ca2ad',
    highlightLight: '#c3d8ee',
    highlightDark: '#7ca7cc',
  },
} as const;
