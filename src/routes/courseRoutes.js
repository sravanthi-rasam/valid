import express from 'express';
import {
    createCourse,
    addCourseSection,
    addLecture,
    uploadLectureVideo,
    uploadLectureResources,
    publishCourse,
    getAllCourses,
    enrollInCourse,
    trackLectureProgress,
    markLectureCompleted,
    getCourseProgress
} from '../services/courseService.js';
import { authenticateJWT } from '../middleware/authMiddleware.js';

const router = express.Router();

/**
 * Courses Top-level Routes
 */
router.post('/courses', async (req, res) => {
    try {
        const result = await createCourse(req.tenantId, req.body);
        res.status(201).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/courses', async (req, res) => {
    try {
        const result = await getAllCourses(req.tenantId, req.query);
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

/**
 * Specific Course Routes
 */
router.post('/courses/:courseId/sections', async (req, res) => {
    try {
        const { courseId } = req.params;
        const result = await addCourseSection(req.tenantId, courseId, req.body);
        res.status(201).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.put('/courses/:courseId/publish', async (req, res) => {
    try {
        const { courseId } = req.params;
        const result = await publishCourse(req.tenantId, courseId, req.body);
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/courses/:courseId/enroll', authenticateJWT, async (req, res) => {
    try {
        const { courseId } = req.params;
        const result = await enrollInCourse(req.tenantId, courseId, req.body, req.user.id);
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.get('/courses/:courseId/progress', authenticateJWT, async (req, res) => {
    try {
        const { courseId } = req.params;
        const result = await getCourseProgress(req.tenantId, courseId, req.user.id);
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

/**
 * Section Routes
 */
router.post('/sections/:sectionId/lectures', async (req, res) => {
    try {
        const { sectionId } = req.params;
        const result = await addLecture(req.tenantId, sectionId, req.body);
        res.status(201).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

/**
 * Lecture Routes
 */
router.post('/lectures/:lectureId/video', async (req, res) => {
    try {
        const { lectureId } = req.params;
        const result = await uploadLectureVideo(req.tenantId, lectureId, req.body);
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/lectures/:lectureId/resources', async (req, res) => {
    try {
        const { lectureId } = req.params;
        const result = await uploadLectureResources(req.tenantId, lectureId, req.body);
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.put('/lectures/:lectureId/last-position', authenticateJWT, async (req, res) => {
    try {
        const { lectureId } = req.params;
        const result = await trackLectureProgress(req.tenantId, lectureId, req.body, req.user.id);
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/lectures/:lectureId/progress', authenticateJWT, async (req, res) => {
    try {
        const { lectureId } = req.params;
        const result = await markLectureCompleted(req.tenantId, lectureId, req.body, req.user.id);
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

export default router;
