# 암기장 AI 카드 생성 API (강사용)

학생 앱 → 이 함수(`POST /api/cards`) → Azure OpenAI `gpt-6-luna` → 카드 JSON

## 보안 설계
- 키 없음: Function App의 **관리 ID**에 Azure OpenAI 리소스의 `Cognitive Services OpenAI User` 역할을 부여
- 수업 코드(`CLASS_CODES`)가 맞아야만 동작, 수업 후 값을 바꾸면 즉시 차단
- 허용 주소(`ALLOWED_ORIGINS`): 기본 `https://*.github.io` (학생 GitHub Pages)
- 입력 3000자·카드 15장 제한, 접속당 분당 6회·수업 코드당 시간당 600회 제한
- Azure OpenAI 배포의 분당 토큰 한도(TPM)와 구독 예산 알림을 함께 설정

## 앱 설정(환경 변수)
| 이름 | 예 |
|---|---|
| AZURE_OPENAI_ENDPOINT | https://<리소스>.openai.azure.com |
| AZURE_OPENAI_DEPLOYMENT | gpt-6-luna |
| CLASS_CODES | VIBE1212 (쉼표로 여러 개) |
| ALLOWED_ORIGINS | https://*.github.io |

## 배포 순서 (포털만 사용)
1. Foundry(Azure OpenAI) 리소스에 `gpt-6-luna` 배포, TPM 한도 설정
2. Function App 만들기: Flex Consumption · Node.js · 관리 ID(시스템 할당) 켜기
3. OpenAI 리소스 › 액세스 제어(IAM) › 역할 할당: Function App 관리 ID에 `Cognitive Services OpenAI User`
4. Function App › 환경 변수에 위 표 입력
5. 강사 GitHub 저장소에 이 폴더 업로드 → Function App › 배포 센터 › GitHub 연결(GitHub Actions 자동 생성)
6. 확인: 학생 앱에서 'AI로 카드 만들기'

로컬 처리 흐름 테스트: `npm install && npm test` (가짜 모델 사용)
