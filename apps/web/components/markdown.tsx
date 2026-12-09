import { cn } from '@sheepfold/ui/lib/utils';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div
      className={cn(
        'prose max-w-none prose-headings:font-bold prose-a:font-normal prose-a:break-words prose-a:underline-offset-4 prose-a:decoration-brand-deep prose-a:decoration-2 hover:prose-a:bg-brand prose-blockquote:font-normal prose-blockquote:not-italic prose-img:rounded-sm',
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
          img: ({ node: _node, alt, ...props }) => (
            // eslint-disable-next-line @next/next/no-img-element -- 外部来源图片尺寸未知，不经 next/image 优化
            <img {...props} alt={alt ?? ''} loading="lazy" referrerPolicy="no-referrer" />
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
