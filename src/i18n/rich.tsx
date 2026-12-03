import React from 'react';
import { t } from './core';

type TagRenderer = (children: React.ReactNode, key: number) => React.ReactNode;

export interface RichProps {
  text: string;
  vars?: Record<string, string | number>;
  components?: Record<string, TagRenderer>;
}

const DEFAULT_TAGS: Record<string, TagRenderer> = {
  b: (children, key) => <strong key={key} className="font-semibold">{children}</strong>,
  strong: (children, key) => <strong key={key} className="font-semibold">{children}</strong>,
  code: (children, key) => <code key={key} className="font-mono">{children}</code>,
  kbd: (children, key) => <kbd key={key} className="font-mono">{children}</kbd>,
};

const TAG_RE = /<(b|strong|code|kbd)>([\s\S]*?)<\/\1>/g;

/**
 * Renders a translated string that contains inline `<b>`, `<strong>`, `<code>`,
 * or `<kbd>` slots so mixed-JSX sentences stay whole and reorder naturally.
 */
export const Rich: React.FC<RichProps> = ({ text, vars, components }) => {
  const translated = t(text, vars);
  const out: React.ReactNode[] = [];
  let last = 0;
  let idx = 0;
  TAG_RE.lastIndex = 0;

  for (const match of translated.matchAll(TAG_RE)) {
    const start = match.index ?? 0;
    if (start > last) out.push(translated.slice(last, start));
    const tag = match[1];
    const inner = match[2];
    const render = components?.[tag] ?? DEFAULT_TAGS[tag];
    out.push(render ? render(inner, idx++) : inner);
    last = start + match[0].length;
  }
  if (last < translated.length) out.push(translated.slice(last));
  return <>{out}</>;
};
