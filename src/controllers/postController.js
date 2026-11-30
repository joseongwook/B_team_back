const db = require('../config/db');

// 게시글 전체 조회
exports.getPosts = async (req, res) => {
    try {
        const [rows] = await db.query('SELECT * FROM posts ORDER BY id DESC');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ message: '서버 오류', error: err.message });
    }
};

// 게시글 생성
exports.createPost = async (req, res) => {
    const { title, content } = req.body;
    if (!title || !content) {
        return res.status(400).json({ message: '제목과 내용을 입력하세요.' });
    }

    try {
        const [result] = await db.query(
            'INSERT INTO posts (title, content) VALUES (?, ?)',
            [title, content]
        );
        res.status(201).json({ id: result.insertId, title, content });
    } catch (err) {
        res.status(500).json({ message: '저장 실패', error: err.message });
    }
};

