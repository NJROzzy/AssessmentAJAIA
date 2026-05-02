import type { Editor } from "@tiptap/react";

function ToolbarButton({
  label,
  active = false,
  disabled = false,
  onClick,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`toolbar-button ${active ? "toolbar-button-active" : ""}`}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function EditorToolbar({
  editor,
  editable,
}: {
  editor: Editor | null;
  editable: boolean;
}) {
  if (!editor) {
    return (
      <div className="toolbar-shell">
        <span className="toolbar-loading">Loading editor...</span>
      </div>
    );
  }

  return (
    <div className="toolbar-shell">
      <div className="toolbar-group">
        <ToolbarButton
          label="Undo"
          disabled={!editable}
          onClick={() => editor.chain().focus().undo().run()}
        />
        <ToolbarButton
          label="Redo"
          disabled={!editable}
          onClick={() => editor.chain().focus().redo().run()}
        />
      </div>

      <div className="toolbar-group">
        <ToolbarButton
          label="Paragraph"
          active={editor.isActive("paragraph")}
          disabled={!editable}
          onClick={() => editor.chain().focus().setParagraph().run()}
        />
        <ToolbarButton
          label="H1"
          active={editor.isActive("heading", { level: 1 })}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        />
        <ToolbarButton
          label="H2"
          active={editor.isActive("heading", { level: 2 })}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        />
        <ToolbarButton
          label="H3"
          active={editor.isActive("heading", { level: 3 })}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        />
      </div>

      <div className="toolbar-group">
        <ToolbarButton
          label="Bold"
          active={editor.isActive("bold")}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleBold().run()}
        />
        <ToolbarButton
          label="Italic"
          active={editor.isActive("italic")}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        />
        <ToolbarButton
          label="Underline"
          active={editor.isActive("underline")}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        />
      </div>

      <div className="toolbar-group">
        <ToolbarButton
          label="Bullets"
          active={editor.isActive("bulletList")}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        />
        <ToolbarButton
          label="Numbers"
          active={editor.isActive("orderedList")}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        />
        <ToolbarButton
          label="Quote"
          active={editor.isActive("blockquote")}
          disabled={!editable}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        />
        <ToolbarButton
          label="Divider"
          disabled={!editable}
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
        />
      </div>
    </div>
  );
}
