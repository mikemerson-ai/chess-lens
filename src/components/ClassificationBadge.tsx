import React from 'react';
import { BookOpen, Check, Star, ThumbsUp, X } from 'lucide-react';
import type { MoveClassification } from '../types/chess';
import { CLASSIFICATION_MAP } from '../utils/classificationMeta';

interface ClassificationBadgeProps {
  classification: MoveClassification;
  size?: 'xs' | 'sm' | 'md';
  showLabel?: boolean;
}

export const ClassificationBadge: React.FC<ClassificationBadgeProps> = ({
  classification,
  size = 'sm',
  showLabel = false,
}) => {
  const meta = CLASSIFICATION_MAP[classification];
  const dims =
    size === 'xs'
      ? 'w-4 h-4 text-[9px]'
      : size === 'md'
        ? 'w-6 h-6 text-[11px]'
        : 'w-5 h-5 text-[10px]';

  const iconSize = size === 'xs' ? 10 : size === 'md' ? 14 : 12;

  const renderGlyph = () => {
    switch (classification) {
      case 'book':
        return <BookOpen size={iconSize} strokeWidth={2.5} />;
      case 'best':
        return <Star size={iconSize} fill="currentColor" strokeWidth={2} />;
      case 'excellent':
        return <ThumbsUp size={iconSize} fill="currentColor" strokeWidth={2} />;
      case 'good':
        return <Check size={iconSize} strokeWidth={3} />;
      case 'miss':
        return <X size={iconSize} strokeWidth={3} />;
      default:
        return <span className="font-extrabold leading-none">{meta.symbol}</span>;
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        style={{ backgroundColor: meta.bgColor, color: meta.textColor }}
        title={meta.label}
        className={`inline-flex items-center justify-center rounded-full shrink-0 shadow-xs ${dims}`}
      >
        {renderGlyph()}
      </span>
      {showLabel && (
        <span style={{ color: meta.color }} className="font-semibold text-xs">
          {meta.label}
        </span>
      )}
    </span>
  );
};
