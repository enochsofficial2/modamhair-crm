# 모담헤어 쿠폰 CRM 시스템 — 설치 및 실행 가이드

---

## 📁 폴더 구조

```
modamhair/
├── server.js          ← 백엔드 서버 (핵심)
├── package.json       ← 필요한 패키지 목록
├── public/
│   └── index.html     ← 고객용 쿠폰 랜딩페이지
├── admin/
│   └── index.html     ← 관리자 페이지
└── db/
    └── modamhair.db   ← 자동 생성됨 (DB파일)
```

---

## 🛠️ 설치 방법 (처음 한 번만)

### 1단계: Node.js 설치
→ https://nodejs.org 접속해서 **LTS 버전** 다운로드 후 설치

### 2단계: 프로젝트 폴더 열기
- 이 폴더(modamhair)를 원하는 위치에 놓기
- 터미널(윈도우: 명령 프롬프트) 열기
- 아래 명령어 입력:
```
cd 폴더경로/modamhair
npm install
```

### 3단계: 서버 실행
```
npm start
```
→ 성공하면: `✅ 모담헤어 서버 실행 중: http://localhost:3000` 표시됨

---

## 🌐 접속 주소

| 페이지 | 주소 |
|--------|------|
| 고객 쿠폰 페이지 | http://localhost:3000 |
| 관리자 페이지 | http://localhost:3000/admin |

---

## 🔑 관리자 비밀번호 설정

`server.js` 파일 열기 → 아래 부분 찾아서 변경:

```javascript
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'modamhair2024';
//                                                     ↑ 여기를 원하는 비밀번호로 변경
```

또는 서버 실행 시:
```
ADMIN_PASSWORD=내비밀번호 npm start
```

---

## 📱 카카오톡 공유 설정

카카오 공유 버튼이 실제로 작동하려면 카카오 앱 키가 필요해요.

1. https://developers.kakao.com 접속
2. 로그인 → 애플리케이션 추가
3. **JavaScript 키** 복사
4. `public/index.html` 맨 아래 부분 찾기:
```javascript
const KAKAO_APP_KEY = 'YOUR_KAKAO_JS_APP_KEY'; // ← 여기에 붙여넣기
```
5. 카카오 개발자 콘솔에서 **플랫폼 → Web** 에 실제 도메인 등록

> 앱 키 없이도 "링크 복사"로 대체 작동합니다.

---

## ☁️ 실제 서버에 올리는 방법

### 방법 A: 카페24, 가비아 호스팅 (Node.js 지원 플랜)
1. 호스팅 신청 (Node.js 지원 상품)
2. FTP로 전체 파일 업로드
3. `npm install` 실행
4. `npm start` 또는 PM2로 실행

### 방법 B: Railway (무료, 추천 👍)
1. https://railway.app 가입
2. GitHub에 이 프로젝트 올리기
3. Railway에서 GitHub 연결 → 자동 배포
4. 환경변수에서 `ADMIN_PASSWORD` 설정

### 방법 C: Render (무료)
1. https://render.com 가입
2. New Web Service → GitHub 연결
3. Build Command: `npm install`
4. Start Command: `npm start`

---

## 🔗 QR코드 생성

서버 주소가 정해지면:
1. https://qr.io 또는 https://qrcode-monkey.com 접속
2. 쿠폰 페이지 URL 입력
3. QR 다운로드 → 인쇄

---

## ⚙️ 주요 설정 값 변경

`server.js` 에서 아래 항목들을 찾아 변경:

| 항목 | 위치 | 기본값 |
|------|------|--------|
| 관리자 비밀번호 | `ADMIN_PASSWORD` | modamhair2024 |
| 쿠폰 유효기간 | `+30 days` | 30일 |
| 추천 포인트 | `reward_point` | 5000 |
| 2단계 보너스 | `reward_point: 1000` | 1000 |

---

## 🆘 문제 해결

**"npm: command not found"**
→ Node.js가 설치되지 않은 것. nodejs.org에서 다시 설치

**포트 이미 사용 중 오류**
→ `server.js`에서 `PORT = 3000`을 다른 번호(3001, 8080 등)로 변경

**DB 오류**
→ `db/` 폴더가 없으면 직접 만들기: `mkdir db`

---

## 📞 기능 요약

### 고객 페이지
- 쿠폰 랜딩 → 정보 입력(이름, 전화번호, 추천코드) → 쿠폰 발급
- 발급 완료 화면에서 카카오 공유 / 예약하기 / 전화 문의
- URL 파라미터로 추천코드 자동 적용 (`?ref=코드`)

### 관리자 페이지 (비밀번호 로그인)
- 대시보드: 발급/사용/전환율/포인트 통계 + 추천 TOP 10
- 고객 DB: 검색, 메모, 전체 목록
- 쿠폰 사용 처리: 번호 조회 → 사용 처리 → 추천인 포인트 자동 적립
- 추천 관리: 추천인별 실적 순위
- 포인트 관리: 수동 지급/차감
- 엑셀 다운로드: 전체 고객 DB 엑셀 파일로 저장
