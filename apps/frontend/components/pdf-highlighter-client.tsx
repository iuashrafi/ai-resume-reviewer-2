"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  PdfHighlighter,
  Highlight,
  Popup,
  AreaHighlight,
  type IHighlight,
  type NewHighlight,
} from "react-pdf-highlighter";
import * as pdfjsLib from "pdfjs-dist";
import Cookies from "js-cookie";
import { CookieNames } from "@/types/enum";

type PdfHighlighterClientProps = {
  fileUrl: string;
};

export default function PdfHighlighterClient({
  fileUrl,
}: PdfHighlighterClientProps) {
  const [highlights, setHighlights] = useState<IHighlight[]>([]);
  const scrollRef = useRef<((highlight: IHighlight) => void) | null>(null);
  const token = Cookies.get(CookieNames.jwtToken);

  try {
    // Use v3 worker path to avoid canvas binding
    (pdfjsLib as any).GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.js",
      import.meta.url
    ).toString();
  } catch {}

  const pdfDocumentPromise = useMemo(() => {
    const params: any = { url: fileUrl, withCredentials: true };
    if (token) params.httpHeaders = { Authorization: `Bearer ${token}` };
    return (pdfjsLib as any).getDocument(params).promise;
  }, [fileUrl, token]);

  const addHighlight = useCallback((newHighlight: NewHighlight) => {
    setHighlights((prev) => [
      ...prev,
      {
        ...newHighlight,
        id: String(Date.now() + Math.random()),
      } as IHighlight,
    ]);
  }, []);

  const updateHighlight = useCallback(
    (highlightId: string, position: any, content: any) => {
      setHighlights((prev) =>
        prev.map((h) =>
          h.id === highlightId ? { ...h, position, content } : h
        )
      );
    },
    []
  );

  return (
    <div className="border rounded-md overflow-hidden">
      <div style={{ height: 800, position: "relative" }}>
        <PdfHighlighter
          pdfDocument={pdfDocumentPromise}
          onScrollChange={() => {}}
          enableAreaSelection={(event) => event.altKey}
          scrollRef={(scrollTo: any) => {
            scrollRef.current = scrollTo as (h: IHighlight) => void;
          }}
          onSelectionFinished={(
            position,
            content,
            hideTipAndSelection,
            transformSelection
          ) => (
            <div className="flex gap-2 bg-white shadow rounded p-2 text-sm">
              <button
                className="px-2 py-1 bg-blue-600 text-white rounded"
                onClick={() => {
                  addHighlight({
                    content,
                    position,
                    comment: { text: "", emoji: "" },
                  });
                  hideTipAndSelection();
                }}
              >
                Highlight
              </button>
              <button
                className="px-2 py-1 bg-gray-200 rounded"
                onClick={() => transformSelection()}
              >
                Area
              </button>
            </div>
          )}
          highlightTransform={(
            highlight,
            index,
            setTip,
            hideTip,
            viewportToScaled,
            screenshot,
            isScrolledTo
          ) => (
            <Popup
              key={highlight.id}
              popupContent={
                <div className="text-xs p-2 max-w-[240px]">
                  {highlight?.content?.text}
                </div>
              }
              onMouseOver={(popupContent) =>
                setTip(highlight, () => popupContent)
              }
              onMouseOut={hideTip}
            >
              <Highlight
                isScrolledTo={isScrolledTo}
                position={highlight.position}
                comment={highlight.comment}
                onClick={() => scrollRef.current?.(highlight as IHighlight)}
              />
            </Popup>
          )}
          highlights={highlights}
        />
      </div>
    </div>
  );
}
