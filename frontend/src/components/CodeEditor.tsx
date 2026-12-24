import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, placeholder as cmPlaceholder } from "@codemirror/view";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import { oneDark } from "@codemirror/theme-one-dark";
import type { VariableResolutionContext } from "../utils/interpolation";
import type { ThemeMode } from "../utils/theme";
import { createVariableAutocompleteExtension } from "./variableAutocompleteExtension";
import { createVariableHighlightExtension } from "./variableHighlightExtension";

export type CodeEditorLanguage = "json" | "xml" | "text";

interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: CodeEditorLanguage;
  readOnly?: boolean;
  placeholder?: string;
  lineWrapping?: boolean;
  ariaLabel?: string;
  variableContext?: VariableResolutionContext | null;
  theme?: ThemeMode;
}

function getLanguageExtension(language: CodeEditorLanguage): Extension {
  switch (language) {
    case "json":
      return json();
    case "xml":
      return xml();
    case "text":
      return [];
  }
}

const darkEditorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      fontSize: "12px",
      backgroundColor: "#181a1f",
      color: "#eef1f6",
    },
    "&.cm-focused": {
      outline: "none",
    },
    ".cm-scroller": {
      overflow: "auto",
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
      lineHeight: "1.6",
    },
    ".cm-content": {
      padding: "10px 0",
    },
    ".cm-gutters": {
      backgroundColor: "#20232a",
      color: "#7e8797",
      borderRight: "1px solid #2f3542",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#2b303b",
      color: "#bcc4d0",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(43, 48, 59, 0.45)",
    },
    ".cm-placeholder": {
      color: "#697384",
    },
  },
  { dark: true }
);

const lightEditorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      fontSize: "12px",
      backgroundColor: "#ffffff",
      color: "#171a20",
    },
    "&.cm-focused": {
      outline: "none",
    },
    ".cm-scroller": {
      overflow: "auto",
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
      lineHeight: "1.6",
    },
    ".cm-content": {
      padding: "10px 0",
      caretColor: "#171a20",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "#171a20",
    },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection":
      {
        backgroundColor: "rgba(59, 130, 246, 0.22)",
      },
    ".cm-gutters": {
      backgroundColor: "#f5f6f8",
      color: "#646e7f",
      borderRight: "1px solid #dfe3eb",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#e6e9ef",
      color: "#171a20",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(230, 233, 239, 0.45)",
    },
    ".cm-placeholder": {
      color: "#8993a4",
    },
  },
  { dark: false }
);

function getThemeExtension(theme: ThemeMode): Extension {
  return theme === "light" ? [lightEditorTheme] : [oneDark, darkEditorTheme];
}

export function CodeEditor({
  value,
  onChange,
  language = "text",
  readOnly = false,
  placeholder = "",
  lineWrapping = true,
  ariaLabel,
  variableContext,
  theme = "dark",
}: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const applyingExternalRef = useRef(false);

  const themeCompartmentRef = useRef(new Compartment());
  const languageCompartmentRef = useRef(new Compartment());
  const readOnlyCompartmentRef = useRef(new Compartment());
  const wrappingCompartmentRef = useRef(new Compartment());
  const placeholderCompartmentRef = useRef(new Compartment());
  const ariaLabelCompartmentRef = useRef(new Compartment());
  const variableHighlightCompartmentRef = useRef(new Compartment());
  const variableAutocompleteCompartmentRef = useRef(new Compartment());

  onChangeRef.current = onChange;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        themeCompartmentRef.current.of(getThemeExtension(theme)),
        languageCompartmentRef.current.of(getLanguageExtension(language)),
        readOnlyCompartmentRef.current.of(EditorState.readOnly.of(readOnly)),
        wrappingCompartmentRef.current.of(
          lineWrapping ? EditorView.lineWrapping : []
        ),
        placeholderCompartmentRef.current.of(
          placeholder ? cmPlaceholder(placeholder) : []
        ),
        ariaLabelCompartmentRef.current.of(
          ariaLabel
            ? EditorView.contentAttributes.of({ "aria-label": ariaLabel })
            : []
        ),
        variableHighlightCompartmentRef.current.of(
          variableContext !== undefined
            ? createVariableHighlightExtension(variableContext)
            : []
        ),
        variableAutocompleteCompartmentRef.current.of(
          !readOnly && variableContext !== undefined
            ? createVariableAutocompleteExtension(variableContext)
            : []
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !applyingExternalRef.current) {
            onChangeRef.current?.(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: container,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Mount editor once; subsequent prop changes are dispatched via compartments/transactions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const currentDoc = view.state.doc.toString();
    if (currentDoc === value) {
      return;
    }
    applyingExternalRef.current = true;
    view.dispatch({
      changes: { from: 0, to: currentDoc.length, insert: value },
    });
    applyingExternalRef.current = false;
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        getThemeExtension(theme)
      ),
    });
  }, [theme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: languageCompartmentRef.current.reconfigure(
        getLanguageExtension(language)
      ),
    });
  }, [language]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure(
        EditorState.readOnly.of(readOnly)
      ),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: wrappingCompartmentRef.current.reconfigure(
        lineWrapping ? EditorView.lineWrapping : []
      ),
    });
  }, [lineWrapping]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: placeholderCompartmentRef.current.reconfigure(
        placeholder ? cmPlaceholder(placeholder) : []
      ),
    });
  }, [placeholder]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: ariaLabelCompartmentRef.current.reconfigure(
        ariaLabel
          ? EditorView.contentAttributes.of({ "aria-label": ariaLabel })
          : []
      ),
    });
  }, [ariaLabel]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: variableHighlightCompartmentRef.current.reconfigure(
        variableContext !== undefined
          ? createVariableHighlightExtension(variableContext)
          : []
      ),
    });
  }, [variableContext]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: variableAutocompleteCompartmentRef.current.reconfigure(
        !readOnly && variableContext !== undefined
          ? createVariableAutocompleteExtension(variableContext)
          : []
      ),
    });
  }, [readOnly, variableContext]);

  return <div ref={containerRef} className="h-full w-full overflow-hidden" />;
}
