"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import type { HighlightedText } from "@/lib/api";
import Cookies from "js-cookie";
import { CookieNames } from "@/types/enum";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

// Configure worker (ESM-friendly)
try {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.js",
    import.meta.url
  ).toString();
} catch {}

type PdfHighlightViewerProps = {
  fileUrl: string;
  highlights: HighlightedText[];
};

function escapeRegex(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function PdfHighlightViewer({
  fileUrl,
  highlights,
}: PdfHighlightViewerProps) {
  const [numPages, setNumPages] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const token = Cookies.get(CookieNames.jwtToken);

  const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

  const { matcher, colorMap, normalizedMap } = useMemo(() => {
    const map = new Map<string, HighlightedText["type"]>();
    const nmap = new Map<string, HighlightedText["type"]>();
    for (const h of highlights || []) {
      if (!h.text) continue;
      map.set(h.text, h.type);
      nmap.set(normalize(h.text), h.type);
    }
    const phrases = Array.from(map.keys()).sort((a, b) => b.length - a.length);
    const regex = phrases.length
      ? new RegExp(
          phrases
            .map((p) => `(${escapeRegex(p).replace(/\\s+/g, "\\s+")})`)
            .join("|"),
          "giu"
        )
      : null;
    return { matcher: regex, colorMap: map, normalizedMap: nmap };
  }, [highlights]);

  const colorForType = (type: HighlightedText["type"]) => {
    switch (type) {
      case "strength":
        return "bg-green-200/60 text-green-900 rounded px-0.5";
      case "weakness":
        return "bg-red-200/60 text-red-900 rounded px-0.5";
      default:
        return "bg-yellow-200/50 text-yellow-900 rounded px-0.5";
    }
  };

  useEffect(() => {
    if (!matcher || !containerRef.current) return;

    const highlightNode = (span: HTMLSpanElement) => {
      if (span.querySelector("mark")) return;
      const text = span.textContent || "";
      matcher.lastIndex = 0; // reset
      const pieces: string[] = [];
      const classes: string[] = [];
      let lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = matcher.exec(text)) !== null) {
        const matchText = m[0];
        const start = m.index;
        const end = start + matchText.length;
        if (start > lastIndex) {
          pieces.push(text.slice(lastIndex, start));
          classes.push("");
        }
        pieces.push(matchText);
        const type =
          colorMap.get(matchText) ||
          normalizedMap.get(normalize(matchText)) ||
          "neutral";
        classes.push(colorForType(type));
        lastIndex = end;
      }
      if (lastIndex < text.length) {
        pieces.push(text.slice(lastIndex));
        classes.push("");
      }

      if (pieces.length > 1) {
        // rebuild innerHTML with mark wrappers
        const html = pieces
          .map((p, idx) => {
            const cls = classes[idx];
            const escaped = p
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;");
            return cls ? `<mark class="${cls}">${escaped}</mark>` : escaped;
          })
          .join("");
        span.innerHTML = html;
      }
    };

    const spans = containerRef.current.querySelectorAll<HTMLSpanElement>(
      ".react-pdf__Page__textContent span"
    );
    spans.forEach(highlightNode);

    // Observe future text layer updates and highlight newly added spans
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((node) => {
          if (!(node instanceof HTMLElement)) return;
          if (
            node.matches &&
            node.matches(".react-pdf__Page__textContent span")
          ) {
            highlightNode(node as HTMLSpanElement);
          } else {
            node
              .querySelectorAll?.(".react-pdf__Page__textContent span")
              .forEach((el) => highlightNode(el as HTMLSpanElement));
          }
        });
      }
    });

    observer.observe(containerRef.current, {
      childList: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, [matcher, colorMap, numPages]);

  return (
    <div className="w-full border rounded-md overflow-hidden bg-white">
      <div className="max-h-[80vh] overflow-auto" ref={containerRef}>
        <Document
          file={{
            url: fileUrl,
          }}
          options={{
            withCredentials: true,
            httpHeaders: token
              ? { Authorization: `Bearer ${token}` }
              : undefined,
          }}
          onLoadSuccess={(pdf) => setNumPages(pdf.numPages)}
          loading={
            <div className="p-6 text-center text-gray-500">Loading PDF…</div>
          }
          error={
            <div className="p-6 text-center text-red-600">
              Failed to load PDF
            </div>
          }
        >
          {Array.from(new Array(numPages || 0), (_, idx) => (
            <Page
              key={`page_${idx + 1}`}
              pageNumber={idx + 1}
              width={800}
              renderAnnotationLayer
              renderTextLayer
            />
          ))}
        </Document>
      </div>
    </div>
  );
}
