import type { ReactNode } from 'react';
import { parseBlocks, type Inline } from '@/lib/post-format';

/** Links members write open in a new tab, without telling the other site where the click came from. */
export const MEMBER_LINK_REL = 'noopener noreferrer nofollow ugc';

function inline(nodes: Inline[], prefix: string): ReactNode[] {
  return nodes.map((node, n) => {
    const key = `${prefix}${n}`;
    if (node.type === 'text') return node.text;
    if (node.type === 'break') return <br key={key} />;
    if (node.type === 'code') return <code key={key}>{node.text}</code>;
    if (node.type === 'strong') return <strong key={key}>{inline(node.children, `${key}.`)}</strong>;
    if (node.type === 'em') return <em key={key}>{inline(node.children, `${key}.`)}</em>;
    return (
      <a key={key} href={node.href} target="_blank" rel={MEMBER_LINK_REL}>
        {inline(node.children, `${key}.`)}
      </a>
    );
  });
}

/** A post or comment body with the formatting lib/post-format allows; every element is built here, never from HTML. */
export default function RichText({ text, className = '' }: { text: string; className?: string }) {
  const blocks = parseBlocks(text);
  if (blocks.length === 0) return null;
  return (
    <div className={`rich-text ${className}`.trim()}>
      {blocks.map((block, n) => {
        const key = `b${n}`;
        switch (block.type) {
          case 'paragraph':
            return <p key={key}>{inline(block.children, `${key}.`)}</p>;
          case 'heading': {
            const Tag = (['h3', 'h4', 'h5'] as const)[block.level - 1];
            return <Tag key={key}>{inline(block.children, `${key}.`)}</Tag>;
          }
          case 'list': {
            const items = block.items.map((item, i) => <li key={`${key}.${i}`}>{inline(item, `${key}.${i}.`)}</li>);
            return block.ordered
              ? <ol key={key} start={block.start === 1 ? undefined : block.start}>{items}</ol>
              : <ul key={key}>{items}</ul>;
          }
          case 'quote':
            return <blockquote key={key}>{inline(block.children, `${key}.`)}</blockquote>;
          default:
            return <pre key={key}><code>{block.text}</code></pre>;
        }
      })}
    </div>
  );
}
