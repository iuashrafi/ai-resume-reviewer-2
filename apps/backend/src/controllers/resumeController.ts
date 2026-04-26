// src/controllers/resumeController.ts
import { Request, Response } from "express";
import { db, resumeAnalyses, jobCategorySchema } from "../db/index.js";
import { and, eq, desc } from "drizzle-orm";
import { analyzeResume } from "../services/resumeAnalyzer.js";
import { z } from "zod";
import { AuthenticatedRequest } from "../types/auth.types.js";
import fs from "fs";
import path from "path";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";

type PdfTextItem = {
  str: string;
  transform: number[];
  width: number;
  height: number;
};

type ExtractedLine = {
  text: string;
  y: number;
  x: number;
  width: number;
  height: number;
};

function groupItemsIntoLines(items: PdfTextItem[]): ExtractedLine[] {
  const linesMap = new Map<number, PdfTextItem[]>();

  items.forEach((item: PdfTextItem) => {
    const y = Math.round(item.transform[5] ?? 0); // y-coordinate (rounded to avoid floating point errors)
    if (!linesMap.has(y)) {
      linesMap.set(y, []);
    }
    linesMap.get(y)?.push(item);
  });

  const lines: ExtractedLine[] = [];

  for (const [y, lineItems] of linesMap) {
    // sort by x-coordinate
    lineItems.sort(
      (a: PdfTextItem, b: PdfTextItem) =>
        (a.transform[4] ?? 0) - (b.transform[4] ?? 0),
    );

    // merge into one string
    const text = lineItems.map((i: PdfTextItem) => i.str).join(" ");
    const minX = Math.min(
      ...lineItems.map((i: PdfTextItem) => i.transform[4] ?? 0),
    );
    const maxX = Math.max(
      ...lineItems.map((i: PdfTextItem) => (i.transform[4] ?? 0) + i.width),
    );
    const height = Math.max(...lineItems.map((i: PdfTextItem) => i.height));

    lines.push({
      text,
      y,
      x: minX,
      width: maxX - minX,
      height,
    });
  }

  // sort lines from top to bottom (y desc in PDF coords)
  lines.sort((a, b) => b.y - a.y);

  return lines;
}

export const textExtraction = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ success: false, message: "No file uploaded." });
      return;
    }

    const pdfData = new Uint8Array(file.buffer);
    const loadingTask = pdfjsLib.getDocument({ data: pdfData });
    const pdfDoc = await loadingTask.promise;

    const extractedLines = [];

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();

      const textItems = textContent.items.flatMap((item): PdfTextItem[] => {
        const candidate = item as Partial<PdfTextItem>;
        if (
          typeof candidate.str === "string" &&
          Array.isArray(candidate.transform) &&
          typeof candidate.width === "number" &&
          typeof candidate.height === "number"
        ) {
          return [
            {
              str: candidate.str,
              transform: candidate.transform,
              width: candidate.width,
              height: candidate.height,
            },
          ];
        }

        return [];
      });

      const lines = groupItemsIntoLines(textItems).map((line) => ({
        ...line,
        page: pageNum,
      }));

      extractedLines.push(...lines);
    }

    res.status(200).json({
      success: true,
      message: "Line-based text extraction successful.",
      data: extractedLines,
    });
  } catch (error) {
    console.error("Error while extracting text from PDF:", error);
    res.status(500).json({
      success: false,
      message: "Text extraction failed.",
    });
  }
};

// export const textExtraction = async (
//   req: AuthenticatedRequest,
//   res: Response
// ) => {
//   try {
//     const file = req.file;
//     if (!file) {
//       res.status(400).json({
//         success: false,
//         message: "No file uploaded.",
//       });
//       return;
//     }

//     console.log("file=", file);

//     // Use in-memory buffer directly
//     const pdfData = new Uint8Array(file.buffer);

//     // Load PDF with pdfjs
//     const loadingTask = pdfjsLib.getDocument({ data: pdfData });
//     const pdfDoc = await loadingTask.promise;

//     const extractedData: any[] = [];

//     for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
//       const page = await pdfDoc.getPage(pageNum);
//       const textContent = await page.getTextContent();

//       textContent.items.forEach((item: any) => {
//         console.log("___________________");
//         console.log("___________________");
//         console.log("item=", item);
//         console.log("___________________");
//         console.log("___________________");
//         extractedData.push({
//           text: item.str,
//           page: pageNum,
//           x: item.transform[4],
//           y: item.transform[5],
//           width: item.width,
//           height: item.height,
//         });
//       });
//     }

//     const highlightTerms = [
//       "Prince",
//       "Dwarka, New Delhi (India)",
//       "JavaScript",
//     ];

//     const matches = extractedData.filter((item) =>
//       highlightTerms.some((term) => item.text.includes(term))
//     );

//     res.status(200).json({
//       success: true,
//       message: "Text extraction successful.",
//       matches,
//       data: extractedData,
//     });
//   } catch (error) {
//     console.error("Error while extracting text from PDF:", error);
//     res.status(500).json({
//       success: false,
//       message: "Text extraction failed.",
//     });
//   }
// };

export const uploadAndAnalyze = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    const { jobCategory } = req.body;
    const userId = req.user?.userId;

    if (!req.file) {
      res.status(400).json({ message: "No PDF file uploaded" });
      return;
    }
    if (!userId) {
      res.status(401).json({ message: "User not authenticated" });
      return;
    }

    const validatedCategory = jobCategorySchema.parse(jobCategory);

    const analysisResult = await analyzeResume(
      req.file.buffer,
      validatedCategory,
    );

    console.log("analysis result = ", analysisResult);

    const [storedAnalysis] = await db
      .insert(resumeAnalyses)
      .values({
        userId: userId,
        fileName: req.file.originalname,
        jobCategory: validatedCategory,
        fullName: analysisResult.fullName,
        overallScore: analysisResult.overallScore,
        sections: analysisResult.sections,
        summary: analysisResult.summary,
        suggestedFixes: analysisResult.suggestedFixes,
        atsScore: analysisResult.atsScore,
        originalText: analysisResult.originalText,
        highlightedText: analysisResult.highlightedText || [],
      })
      .returning();

    if (!storedAnalysis) {
      res.status(500).json({ message: "Failed to store analysis" });
      return;
    }

    // Persist uploaded PDF to disk, named by analysis id
    const uploadsRoot = path.resolve(process.cwd(), "uploads", "resumes");
    await fs.promises.mkdir(uploadsRoot, { recursive: true });
    const pdfPath = path.join(uploadsRoot, `${storedAnalysis.id}.pdf`);
    await fs.promises.writeFile(pdfPath, req.file.buffer);

    res.status(201).json({
      success: true,
      message: "Successfully analyzed resume",
      ...storedAnalysis,
      ...analysisResult,
    });
  } catch (error) {
    console.error("resume upload and analyse error:", error);
    res.status(500).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Failed to analyze resume",
    });
  }
};

export const deleteAnalysis = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    const id = req.params.id ? parseInt(req.params.id) : null;
    const userId = req.user?.userId;

    if (!id) {
      res.status(400).json({ message: "Invalid analysis ID" });
      return;
    }

    if (!userId) {
      res.status(401).json({ message: "User not authenticated" });
      return;
    }

    const [deletedAnalysis] = await db
      .delete(resumeAnalyses)
      .where(and(eq(resumeAnalyses.id, id), eq(resumeAnalyses.userId, userId)))
      .returning({ id: resumeAnalyses.id });

    if (!deletedAnalysis) {
      res.status(404).json({ message: "Analysis not found" });
      return;
    }

    const pdfPath = path.resolve(
      process.cwd(),
      "uploads",
      "resumes",
      `${id}.pdf`,
    );

    await fs.promises.unlink(pdfPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") {
        console.error("Failed to delete analysis PDF:", error);
      }
    });

    res.status(204).send();
  } catch (error) {
    console.error("Delete analysis error:", error);
    res.status(500).json({ message: "Failed to delete analysis" });
  }
};

export const getAnalysisById = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    const id = req.params.id ? parseInt(req.params.id) : null;
    if (!id) {
      res.status(400).json({ message: "Invalid analysis ID" });
      return;
    }

    const [analysis] = await db
      .select()
      .from(resumeAnalyses)
      .where(eq(resumeAnalyses.id, id));

    if (!analysis) {
      res.status(404).json({ message: "Analysis not found" });
      return;
    }

    // Check if user owns this analysis
    const userId = req.user?.userId;
    if (analysis.userId !== userId) {
      res.status(403).json({ message: "Access denied" });
      return;
    }

    res.json(analysis);
  } catch (error) {
    console.error("Get analysis error:", error);
    res.status(500).json({
      message:
        error instanceof Error ? error.message : "Failed to retrieve analysis",
    });
  }
};

export const getAnalysisPdf = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    const id = req.params.id ? parseInt(req.params.id) : null;
    if (!id) {
      res.status(400).json({ message: "Invalid analysis ID" });
      return;
    }

    const [analysis] = await db
      .select()
      .from(resumeAnalyses)
      .where(eq(resumeAnalyses.id, id));

    if (!analysis) {
      res.status(404).json({ message: "Analysis not found" });
      return;
    }

    const userId = req.user?.userId;
    if (analysis.userId !== userId) {
      res.status(403).json({ message: "Access denied" });
      return;
    }

    const pdfPath = path.resolve(
      process.cwd(),
      "uploads",
      "resumes",
      `${id}.pdf`,
    );
    try {
      await fs.promises.access(pdfPath, fs.constants.R_OK);
    } catch {
      res.status(404).json({ message: "PDF not found" });
      return;
    }

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename=resume-${id}.pdf`);
    const stream = fs.createReadStream(pdfPath);
    stream.pipe(res);
  } catch (error) {
    console.error("Get analysis PDF error:", error);
    res.status(500).json({ message: "Failed to retrieve resume PDF" });
  }
};

export const getAllResumeAnalyses = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    const userId = req.user?.userId;

    if (!userId) {
      res.status(401).json({ message: "User not authenticated" });
      return;
    }

    const analyses = await db
      .select()
      .from(resumeAnalyses)
      .where(eq(resumeAnalyses.userId, userId))
      .orderBy(desc(resumeAnalyses.createdAt));

    res.json(analyses);
  } catch (error) {
    console.error("Error fetching user analyses:", error);
    res.status(500).json({ message: "Failed to fetch analyses" });
  }
};

export const getAnalysisStats = async (
  req: AuthenticatedRequest,
  res: Response,
) => {
  try {
    const userId = req.user?.userId;

    console.log("stats is being called");
    if (!userId) {
      res.status(401).json({ message: "User not authenticated" });
      return;
    }

    // Get all user analyses for stats calculation
    const analyses = await db
      .select({
        id: resumeAnalyses.id,
        overallScore: resumeAnalyses.overallScore,
        jobCategory: resumeAnalyses.jobCategory,
        createdAt: resumeAnalyses.createdAt,
      })
      .from(resumeAnalyses)
      .where(eq(resumeAnalyses.userId, userId))
      .orderBy(desc(resumeAnalyses.createdAt));

    if (analyses.length === 0) {
      res.json({
        totalAnalyses: 0,
        averageScore: 0,
        lastAnalysis: null,
        topJobCategory: null,
        scoreImprovement: 0,
      });
      return;
    }

    // Calculate statistics
    const totalAnalyses = analyses.length;
    const averageScore = Math.round(
      analyses.reduce((sum, analysis) => sum + analysis.overallScore, 0) /
        totalAnalyses,
    );
    const lastAnalysis = analyses[0]?.createdAt || null;

    // Find most common job category
    const jobCategoryCounts = analyses.reduce(
      (acc, analysis) => {
        acc[analysis.jobCategory] = (acc[analysis.jobCategory] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );

    const topJobCategory =
      Object.entries(jobCategoryCounts).sort(([, a], [, b]) => b - a)[0]?.[0] ||
      null;

    // Calculate score improvement (compare first and last analysis)
    let scoreImprovement = 0;
    if (analyses.length >= 2) {
      const latestScore = analyses[0]?.overallScore;
      const firstScore = analyses[analyses.length - 1]?.overallScore;
      scoreImprovement =
        latestScore && firstScore ? latestScore - firstScore : 0;
    }

    res.status(200).json({
      totalAnalyses,
      averageScore,
      lastAnalysis,
      topJobCategory,
      scoreImprovement,
    });
  } catch (error) {
    console.error("Get analysis stats error:", error);
    res.status(500).json({ message: "Failed to get analysis statistics" });
  }
};
