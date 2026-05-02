import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import { EditorToolbar } from "./EditorToolbar";
import type { DocumentLayoutMode } from "../types";

function QuickActionButton({
  label,
  active = false,
  onClick,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`editor-context-item ${active ? "editor-context-item-active" : ""}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export type RichTextEditorHandle = {
  insertAttachmentCitation: (label: string) => void;
  getSelectedText: () => string;
};

type RichTextEditorProps = {
  title: string;
  value: string;
  layoutMode: DocumentLayoutMode;
  editable: boolean;
  onChange: (nextValue: string) => void;
  onLayoutChange: (nextValue: DocumentLayoutMode) => void;
  onOpenAttachmentPicker: () => void;
  loading: boolean;
};

export const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(function RichTextEditor({
  title,
  value,
  layoutMode,
  editable,
  onChange,
  onLayoutChange,
  onOpenAttachmentPicker,
  loading,
}, ref) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number }>({
    top: 108,
    left: 64,
  });
  const menuRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const selectedTextRef = useRef("");

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3],
        },
      }),
      Underline,
    ],
    content: value,
    editorProps: {
      attributes: {
        class: "editor-content prose max-w-none focus:outline-none",
      },
    },
    editable,
    immediatelyRender: false,
    onUpdate({ editor: currentEditor }) {
      onChange(currentEditor.getHTML());
    },
    onSelectionUpdate({ editor: currentEditor }) {
      selectedTextRef.current = currentEditor.state.doc
        .textBetween(
          currentEditor.state.selection.from,
          currentEditor.state.selection.to,
          " ",
        )
        .trim();
    },
  });

  useEffect(() => {
    if (!editor) {
      return;
    }

    if (editor.getHTML() !== value) {
      editor.commands.setContent(value, {
        emitUpdate: false,
      });
    }
  }, [editor, value]);

  useEffect(() => {
    if (!editor) {
      return;
    }

    editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (menuRef.current && target && menuRef.current.contains(target)) {
        return;
      }

      setMenuOpen(false);
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [menuOpen]);

  useImperativeHandle(ref, () => ({
    insertAttachmentCitation(label: string) {
      if (!editor) {
        return;
      }

      const citation = `[Photo: ${label}] `;
      editor.chain().focus().insertContent(citation).run();
    },
    getSelectedText() {
      return selectedTextRef.current;
    },
  }), [editor]);

  function runEditorAction(action: () => void) {
    action();
    setMenuOpen(false);
  }

  function openQuickMenu(targetElement: HTMLDivElement) {
    const pageRect = pageRef.current?.getBoundingClientRect();
    const contentRect = targetElement.getBoundingClientRect();

    if (pageRect) {
      setMenuPosition({
        top: Math.max(90, contentRect.top - pageRect.top + 8),
        left: Math.max(24, contentRect.left - pageRect.left),
      });
    }

    setMenuOpen(true);
  }

  return (
    <section className="editor-card">
      <EditorToolbar editor={editor} editable={editable} />
      <div className="editor-gesture-hint">
        {editable
          ? "Right-click inside the page to open a compact quick-actions strip near the start of the writing area."
          : "View-only access is enabled for this document."}
      </div>

      <div className="paper-frame">
        <div
          ref={pageRef}
          className={`paper-page ${layoutMode === "two-column" ? "paper-page-two-column" : ""}`}
        >
          <div className="paper-title">{title || "Untitled document"}</div>
          {loading ? <p className="editor-loading">Opening document...</p> : null}
          <div
            onContextMenu={(event) => {
              event.preventDefault();
              openQuickMenu(event.currentTarget);
            }}
          >
            <EditorContent editor={editor} />
          </div>

          {menuOpen && editor && editable ? (
            <div
              ref={menuRef}
              className="editor-context-menu"
              style={{ top: menuPosition.top, left: menuPosition.left }}
            >
              <QuickActionButton
                label="B"
                active={editor.isActive("bold")}
                onClick={() => runEditorAction(() => editor.chain().focus().toggleBold().run())}
              />
              <QuickActionButton
                label="I"
                active={editor.isActive("italic")}
                onClick={() => runEditorAction(() => editor.chain().focus().toggleItalic().run())}
              />
              <QuickActionButton
                label="U"
                active={editor.isActive("underline")}
                onClick={() => runEditorAction(() => editor.chain().focus().toggleUnderline().run())}
              />
              <QuickActionButton
                label="H1"
                active={editor.isActive("heading", { level: 1 })}
                onClick={() =>
                  runEditorAction(() => editor.chain().focus().toggleHeading({ level: 1 }).run())
                }
              />
              <QuickActionButton
                label="H2"
                active={editor.isActive("heading", { level: 2 })}
                onClick={() =>
                  runEditorAction(() => editor.chain().focus().toggleHeading({ level: 2 }).run())
                }
              />
              <QuickActionButton
                label="Bullets"
                active={editor.isActive("bulletList")}
                onClick={() =>
                  runEditorAction(() => editor.chain().focus().toggleBulletList().run())
                }
              />
              <QuickActionButton
                label="Numbers"
                active={editor.isActive("orderedList")}
                onClick={() =>
                  runEditorAction(() => editor.chain().focus().toggleOrderedList().run())
                }
              />
              <QuickActionButton
                label="Quote"
                active={editor.isActive("blockquote")}
                onClick={() =>
                  runEditorAction(() => editor.chain().focus().toggleBlockquote().run())
                }
              />
              <QuickActionButton
                label="Divider"
                onClick={() =>
                  runEditorAction(() => editor.chain().focus().setHorizontalRule().run())
                }
              />
              <QuickActionButton
                label="Clear"
                onClick={() =>
                  runEditorAction(() => {
                    editor.chain().focus().unsetAllMarks().clearNodes().run();
                  })
                }
              />
              <QuickActionButton
                label="Image"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAttachmentPicker();
                }}
              />
              <QuickActionButton
                label="1 Col"
                active={layoutMode === "standard"}
                onClick={() => {
                  onLayoutChange("standard");
                  setMenuOpen(false);
                }}
              />
              <QuickActionButton
                label="2 Col"
                active={layoutMode === "two-column"}
                onClick={() => {
                  onLayoutChange("two-column");
                  setMenuOpen(false);
                }}
              />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
});
