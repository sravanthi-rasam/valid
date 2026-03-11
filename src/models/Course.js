/**
 * Course Model
 * MongoDB schema for courses collection
 */

export const CourseSchema = {
    _id: null, // MongoDB ObjectId
    title: String,
    subtitle: String,
    description: String,
    category: String,
    subcategory: String,
    level: String,
    language: String,
    price: Number,
    discount_price: Number,
    thumbnail: String,
    promo_video_url: String,
    duration: String,
    instructor_id: Number,
    tags: [String],
    requirements: [String],
    learning_outcomes: [String],
    status: String, // 'draft', 'published'
    post_date: Date,
    sections: [
        {
            _id: String, // UUID for section
            title: String,
            position: Number,
            lectures: [
                {
                    _id: String, // UUID for lecture
                    title: String,
                    description: String,
                    lecture_type: String, // 'video', 'document'
                    duration: Number, // in seconds
                    is_preview: Boolean,
                    position: Number,
                    video_url: String,
                    resources: [
                        {
                            name: String,
                            file_url: String
                        }
                    ]
                }
            ]
        }
    ],
    createdAt: Date,
    updatedAt: Date,
};

/**
 * Progress Model
 * MongoDB schema for user course progress
 */
export const EnrollmentSchema = {
    _id: null,
    user_id: Number,
    course_id: Number,
    payment_id: String,
    progress_percentage: Number,
    last_watched_lecture_id: String,
    completed_lectures: [String], // Array of lecture IDs
    last_positions: Object, // Map of lectureId -> timeInSeconds
    enrolledAt: Date,
};

export async function createCourseIndexes(collection) {
    await collection.createIndex({ category: 1 });
    await collection.createIndex({ status: 1 });
    await collection.createIndex({ instructor_id: 1 });
}

export async function createEnrollmentIndexes(collection) {
    await collection.createIndex({ user_id: 1, course_id: 1 }, { unique: true });
}
