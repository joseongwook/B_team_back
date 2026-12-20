# B_team_back
비팀 백엔드

서버세팅
### `npm init -y` 초기화
### `npm install express mysql2 dotenv cors multer bcryptjs jsonwebtoken` 서버, DB, 파일 업로드, bcrypt 비밀번호 해시, JWT 인증
### `npm install -D nodemon` nodemon

`.env`에 충분히 긴 임의 문자열을 `JWT_SECRET`으로 설정해야 합니다. 이전 `SESSION_SECRET` 설정은 이전 환경과의 호환을 위해 사용할 수 있지만, 새 배포에서는 `JWT_SECRET`을 설정하세요.

서버테스트
### `npm run dev`

서버확인
http://localhost:5000/api/posts

빈 배열 출력시 정상 작동[]