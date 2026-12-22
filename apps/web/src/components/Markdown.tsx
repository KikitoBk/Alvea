import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { isPlantUml } from '@alvea/model';
import { isValidElement } from 'react';
import { DiagramFigure } from './Diagrams';

/**
 * Markdown written by others on GitHub. Raw HTML is dropped, never run: this
 * page holds the person's GitHub token. Loaded on demand.
 */
export default function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          pre: ({ children }) => {
            const code = isValidElement<{ className?: string; children?: unknown }>(children) ? children.props : null;
            const language = code?.className?.match(/language-(\S+)/)?.[1];
            return isPlantUml(language) ? <DiagramFigure source={String(code!.children)} /> : <pre>{children}</pre>;
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
