// src/routes/resumeRoutes.ts
import { Router } from "express";
import multer from "multer";
import {
  getAllResumeAnalyses,
  getAnalysisById,
  getAnalysisStats,
  uploadAndAnalyze,
  getAnalysisPdf,
  textExtraction,
} from "../controllers/resumeController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";

const router: Router = Router();

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === "application/pdf") {
      cb(null, true);
    } else {
      cb(new Error("Only PDF files are allowed"));
    }
  },
});

// router.use(authMiddleware);

router.post("/upload", upload.single("resume"), textExtraction);
// router.post("/upload", upload.single("resume"), uploadAndAnalyze);
router.get("/analyses/:id", getAnalysisById);
router.get("/analyses/:id/pdf", getAnalysisPdf);
router.get("/analyses", getAllResumeAnalyses);
router.get("/analyses/stats", getAnalysisStats);
// router.get("/analyses/search", ResumeController.searchAnalyses);
// router.get("/analyses/stats", ResumeController.getAnalysisStats);
// router.put("/analyses/:id", ResumeController.updateAnalysis);
// router.delete("/analyses/:id", ResumeController.deleteAnalysis);
// router.get("/job-categories", ResumeController.getJobCategories);

export default router;
