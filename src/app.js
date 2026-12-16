const express = require('express');
const cors = require('cors');
const session = require('express-session');
require('dotenv').config();

const postRoutes = require('./routes/postRoutes');
const loginRoutes = require('./routes/loginRoutes');
const adminLoginRoutes = require('./routes/adminLoginRoutes');
const productRoutes = require('./routes/productRoutes');
const memberRoutes = require('./routes/memberRoutes');
const adminProductRoutes = require('./routes/adminProductRoutes');
const adminMemberRoutes = require('./routes/adminMemberRoutes');

const app = express();
const PORT = process.env.PORT || 4000;


// 미들웨어 설정
app.use(cors({
    origin: 'http://localhost:3000',
    credentials: true,
})); // React 개발 서버 허용

app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 1000 * 60 * 30,
    },
}));

app.use(express.json()); // JSON 요청 본문 파싱

// 라우트 등록
app.use('/api/posts', postRoutes);
app.use('/api/login', loginRoutes);
app.use('/api/product',productRoutes);
app.use('/api/member',memberRoutes);

app.use('/api/adminLogin',adminLoginRoutes);
app.use('/api/adminProduct',adminProductRoutes);
app.use('/api/adminMember',adminMemberRoutes);

// 서버 실행
app.listen(PORT, () => {
    console.log(`백엔드 서버 실행 중: http://localhost:${PORT}`);
});