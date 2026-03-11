# Superadmin + Candidate Backend Service

This backend service powers the Superadmin and Candidate portals for ValidProfile. It is built with Node.js, Express, MongoDB, and MySQL.

## 📂 Folder Structure

```
Backend-Superadmin-Candidate/
├── scripts/             # Data seeding and utility scripts
├── src/
│   ├── config/          # Configuration (DB, Swagger, etc.)
│   ├── db/              # Database connection logic
│   ├── middleware/      # Express middlewares (auth, cors, rateLimiter)
│   ├── models/          # Mongoose models
│   ├── routes/          # API route definitions
│   ├── services/        # Business logic services
│   ├── redis/           # Redis client setup
│   ├── utils/           # Helper utilities
│   └── index.js         # Application entry point
├── uploads/             # Directory for file uploads
├── .env                 # Environment variables
├── package.json         # Dependencies and scripts
└── test-create-admin-and-credits.js
```

## 🚀 How to Run

1.  **Install Dependencies**:
    ```bash
    npm install
    ```

2.  **Configure Environment**:
    Ensure the `.env` file exists with all required variables (database URIs, JWT secrets, etc.).

3.  **Start the Server**:
    *   **Development Mode** (with nodemon):
        ```bash
        npm run dev
        ```
    *   **Production/Standard Mode**:
        ```bash
        npm start
        ```

4.  **Verify Running**:
    The server typically runs on port **5000**.
    Health check: `http://localhost:5000/health`

## 📚 API Documentation (Swagger)

The API documentation is available via Swagger UI.

*   **URL**: [`http://localhost:5000/api-docs`](http://localhost:5000/api-docs)

Visit this URL in your browser after starting the server to explore and test the API endpoints.
## 🤝 Contributing

Contributions are welcome! Please follow the Pull Request workflow to suggest changes.
