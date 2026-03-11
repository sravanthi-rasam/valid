import { v4 as uuidv4 } from 'uuid';
import { getDB, findOne, insertOne, updateOne } from '../db/mysql.js';

/**
 * Create a new course
 */
export async function createCourse(organizationId, courseData) {
    const db = await getDB(organizationId);
    const courseId = uuidv4();

    const course = {
        id: courseId,
        title: courseData.title,
        subtitle: courseData.subtitle,
        description: courseData.description,
        category: courseData.category,
        subcategory: courseData.subcategory,
        level: courseData.level,
        language: courseData.language,
        price: courseData.price,
        discount_price: courseData.discount_price,
        thumbnail: courseData.thumbnail,
        promo_video_url: courseData.promo_video_url,
        duration: courseData.duration,
        instructor_id: courseData.instructor_id,
        tags: JSON.stringify(courseData.tags || []),
        requirements: JSON.stringify(courseData.requirements || []),
        learning_outcomes: JSON.stringify(courseData.learning_outcomes || []),
        status: courseData.status || 'draft',
        post_date: courseData.post_date || new Date().toISOString().split('T')[0]
    };

    await insertOne({ pool: db, table: 'courses' }, course);

    return {
        success: true,
        message: 'Course created successfully',
        data: {
            course_id: courseId,
            title: course.title,
            status: course.status,
            created_at: new Date()
        }
    };
}

/**
 * Add a section to a course
 */
export async function addCourseSection(organizationId, courseId, sectionData) {
    const db = await getDB(organizationId);
    const sectionId = uuidv4();

    const section = {
        id: sectionId,
        course_id: courseId,
        title: sectionData.title,
        order_index: sectionData.order_index || 0
    };

    await insertOne({ pool: db, table: 'course_sections' }, section);

    return {
        success: true,
        section_id: sectionId,
        message: 'Section created successfully'
    };
}

/**
 * Add a lecture to a section
 */
export async function addLecture(organizationId, sectionId, lectureData) {
    const db = await getDB(organizationId);
    const lectureId = uuidv4();

    const lecture = {
        id: lectureId,
        section_id: sectionId,
        title: lectureData.title,
        description: lectureData.description,
        video_url: null,
        duration: null,
        is_preview: lectureData.is_preview || false,
        order_index: lectureData.order_index || 0,
        resources: JSON.stringify([])
    };

    await insertOne({ pool: db, table: 'course_lectures' }, lecture);

    return {
        success: true,
        lecture_id: lectureId,
        message: 'Lecture created successfully'
    };
}

/**
 * Upload lecture video
 */
export async function uploadLectureVideo(organizationId, lectureId, videoData) {
    const db = await getDB(organizationId);

    await updateOne(
        { pool: db, table: 'course_lectures' },
        { id: lectureId },
        {
            video_url: videoData.video_url,
            duration: videoData.video_duration
        }
    );

    return {
        success: true,
        message: 'Video uploaded successfully'
    };
}

/**
 * Upload lecture resources
 */
export async function uploadLectureResources(organizationId, lectureId, resourcesData) {
    const db = await getDB(organizationId);

    await updateOne(
        { pool: db, table: 'course_lectures' },
        { id: lectureId },
        {
            resources: JSON.stringify(resourcesData.resources || [])
        }
    );

    return {
        success: true,
        message: 'Resources uploaded'
    };
}

/**
 * Publish course
 */
export async function publishCourse(organizationId, courseId, statusData) {
    const db = await getDB(organizationId);

    await updateOne(
        { pool: db, table: 'courses' },
        { id: courseId },
        { status: statusData.status }
    );

    return {
        success: true,
        message: 'Course updated successfully'
    };
}

/**
 * Get all courses
 */
export async function getAllCourses(organizationId, queryParams = {}) {
    const db = await getDB(organizationId);

    const page = Number(queryParams.page) || 1;
    const limit = Number(queryParams.limit) || 12;
    const offset = (page - 1) * limit;

    // Use .query instead of .execute for LIMIT/OFFSET as it's more reliable
    // with some MySQL versions/drivers for these specific clauses
    const [courses] = await db.query(
        `SELECT * FROM courses WHERE status = 'published' LIMIT ? OFFSET ?`,
        [limit, offset]
    );

    const [countResult] = await db.query(
        `SELECT COUNT(*) as total FROM courses WHERE status = 'published'`
    );
    const total = countResult[0].total;

    const totalPages = Math.ceil(total / limit);

    return {
        success: true,
        pagination: {
            currentPage: page,
            totalPages,
            totalCourses: total,
            limit,
            hasNextPage: page < totalPages,
            hasPreviousPage: page > 1
        },
        courses: courses.map(c => ({
            id: c.id,
            title: c.title,
            subtitle: c.subtitle,
            description: c.description,
            price: c.price,
            discountPrice: c.discount_price,
            thumbnail: c.thumbnail,
            duration: c.duration,
            level: c.level,
            language: c.language,
            category: c.category,
            instructor_id: c.instructor_id
        }))
    };
}

/**
 * Enroll in course
 */
export async function enrollInCourse(organizationId, courseId, enrollmentData, userId) {
    const db = await getDB(organizationId);
    const enrollmentId = uuidv4();

    const enrollment = {
        id: enrollmentId,
        user_id: userId,
        course_id: courseId,
        payment_id: enrollmentData.payment_id,
        status: 'active'
    };

    await db.execute(
        `INSERT IGNORE INTO course_enrollments (id, user_id, course_id, payment_id, status) VALUES (?, ?, ?, ?, ?)`,
        [enrollment.id, enrollment.user_id, enrollment.course_id, enrollment.payment_id, enrollment.status]
    );

    return {
        success: true,
        message: 'Enrollment successful'
    };
}

/**
 * Track lecture progress
 */
export async function trackLectureProgress(organizationId, lectureId, progressData, userId) {
    const db = await getDB(organizationId);

    // Find the course ID for this lecture
    const [[lectureInfo]] = await db.execute(
        `SELECT s.course_id FROM course_lectures l 
         JOIN course_sections s ON l.section_id = s.id 
         WHERE l.id = ?`,
        [lectureId]
    );

    if (!lectureInfo) {
        throw new Error('Lecture not found');
    }

    const courseId = lectureInfo.course_id;

    // Find enrollment for this specific course
    const enrollment = await findOne(
        { pool: db, table: 'course_enrollments' },
        { user_id: userId, course_id: courseId }
    );

    if (!enrollment) {
        throw new Error(`Enrollment not found for course ID: ${courseId}. Please enroll first.`);
    }

    const progressId = uuidv4();

    await db.execute(
        `INSERT INTO lecture_progress (id, enrollment_id, lecture_id, last_position, resource_url) 
     VALUES (?, ?, ?, ?, ?) 
     ON DUPLICATE KEY UPDATE last_position = ?, resource_url = ?`,
        [
            progressId,
            enrollment.id,
            lectureId,
            progressData.last_watched_time,
            progressData.resource_url,
            progressData.last_watched_time,
            progressData.resource_url
        ]
    );

    return {
        success: true,
        message: 'Progress saved'
    };
}

/**
 * Mark lecture completed
 */
export async function markLectureCompleted(organizationId, lectureId, completionData, userId) {
    const db = await getDB(organizationId);

    // Find the course ID for this lecture
    const [[lectureInfo]] = await db.execute(
        `SELECT s.course_id FROM course_lectures l 
         JOIN course_sections s ON l.section_id = s.id 
         WHERE l.id = ?`,
        [lectureId]
    );

    if (!lectureInfo) {
        throw new Error('Lecture not found');
    }

    const courseId = lectureInfo.course_id;

    // Find enrollment for this specific course
    const enrollment = await findOne(
        { pool: db, table: 'course_enrollments' },
        { user_id: userId, course_id: courseId }
    );

    if (!enrollment) {
        throw new Error(`Enrollment not found for course ID: ${courseId}. Please enroll first.`);
    }

    const progressId = uuidv4();
    const isCompleted = completionData.completed ? 1 : 0;

    await db.execute(
        `INSERT INTO lecture_progress (id, enrollment_id, lecture_id, is_completed) 
     VALUES (?, ?, ?, ?) 
     ON DUPLICATE KEY UPDATE is_completed = ?`,
        [progressId, enrollment.id, lectureId, isCompleted, isCompleted]
    );

    return {
        success: true,
        message: 'Lecture status updated'
    };
}

/**
 * Get course progress
 */
export async function getCourseProgress(organizationId, courseId, userId) {
    const db = await getDB(organizationId);

    const enrollment = await findOne({ pool: db, table: 'course_enrollments' }, { user_id: userId, course_id: courseId });

    if (!enrollment) {
        return {
            course_id: courseId,
            user_id: userId,
            progress_percentage: 0
        };
    }

    return {
        course_id: enrollment.course_id,
        user_id: enrollment.user_id,
        progress_percentage: enrollment.progress_percentage || 0
    };
}
