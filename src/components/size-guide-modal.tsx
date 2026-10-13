/**
 * Popup with the size chart shown from the product page.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/size-guide-modal";
 */
export function SizeGuideModal({
  onClose,
  title,
  body,
}: {
  onClose: () => void;
  title: string;
  body: string;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto bg-card p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm uppercase tracking-[0.2em]">{title}</h3>
          <button
            onClick={onClose}
            className="text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
          >
            Close
          </button>
        </div>
        <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-foreground">
          {body}
        </pre>
      </div>
    </div>
  );
}

export default SizeGuideModal;
