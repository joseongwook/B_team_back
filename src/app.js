const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

if (!process.env.JWT_SECRET && !process.env.SESSION_SECRET) {
    throw new Error('JWT_SECRET must be configured before starting the server.');
}

const postRoutes = require('./routes/postRoutes');
const productRoutes = require('./routes/productRoutes');
const memberRoutes = require('./routes/memberRoutes');
const adminProductRoutes = require('./routes/adminProductRoutes');
const adminMemberRoutes = require('./routes/adminMemberRoutes');
const adminDashBoardRoutes = require('./routes/adminDashBoardRoutes');
const cartRoutes = require('./routes/cartRoutes');
const mainRoutes = require('./routes/mainRoutes')

const app = express();
const PORT = process.env.PORT || 4000;

app.use(express.static(path.join(__dirname, 'public')));

// 미들웨어 설정
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((url) => url.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin: [...allowedOrigins, 'http://localhost:3000'],
    credentials: true,
  })
);
app.use(express.json()); // JSON 요청 본문 파싱
app.use('/public', express.static(path.join(__dirname, '../public')));
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// 라우트 등록

app.use('/api/posts', postRoutes);
app.use('/api/product',productRoutes);
app.use('/api/member',memberRoutes);
app.use('/api/cart',cartRoutes);
app.use('/api/adminProduct',adminProductRoutes);
app.use('/api/adminMember',adminMemberRoutes);
app.use('/api/adminDashBoard',adminDashBoardRoutes);

app.use('/api/main', mainRoutes);

// 서버 실행
app.listen(PORT, () => {
    console.log(`백엔드 서버 실행 중: port ${PORT}`);
});