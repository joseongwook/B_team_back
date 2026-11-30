const express = require('express');
const cors = require('cors');
require('dotenv').config();

const postRoutes = require('./routes/postRoutes');
const loginRoutes = require('./routes/loginRoutes');

const app = express();
const PORT = process.env.PORT || 4000;


// 미들웨어 설정
app.use(cors({
    origin: 'http://localhost:3000',
    credentials: true,
})); // React 개발 서버 허용
app.use(express.json()); // JSON 요청 본문 파싱

// 라우트 등록
app.use('/api/posts', postRoutes);
app.use('/api/login', loginRoutes);

// 서버 실행
app.listen(PORT, () => {
    console.log(`백엔드 서버 실행 중: http://localhost:${PORT}`);
});