# LongWeekend — 글로벌 황금연휴·연차 최적화 플래너 (웹 테스트판)

- 라이브: https://ones4u.github.io/longweekend-app/
- 개인정보처리방침: https://ones4u.github.io/longweekend-app/privacy.html
- 기획서: `plans/new-ad-apps-v1/02-long-weekend-planner.md`
- 데이터 확인일: **2026-12-22** (`checked: 2026-12-22`, `reviewDue: 2027-01-15`)

## 무엇을 하나

| 탭 | 내용 |
| --- | --- |
| **Plan** | 국가(6개국)·연도(2026/2027/2028)·**연차 일수 스테퍼(0~15)** 선택 → **Top 3 최적 황금연휴** (총 휴식일·연차 일수·효율·날짜 범위·이유·연차 날짜 칩), **연차 예산 최고 조합**(연중 겹치지 않는 구간 DP 최적화), 전체 구간 목록(총 휴식일/효율/날짜순 정렬, 더 보기), 구간별 **텍스트 공유**·**저장**·**공유 카드(PNG)** |
| **Calendar** | 12개월 달력(주 시작 월/일 설정), 공휴일·대체공휴일·임시/선거일 색상 구분, Top 1 구간 밴드와 연차일 점 표시, 날짜 탭 → 공휴일명·현지어·유형·지역·메모·출처 확인 |
| **Team** | 2~5개국 팀 공휴일 비교 — **같이 쉬는 날**, **커버리지 공백**(한쪽만 일하는 날), **월별 공휴일 히트맵**. 2개국 무료, 3개국 이상은 리워드 광고(시뮬레이션)로 열기 |
| **Saved** | 저장한 계획(열기·삭제), 설정(주 시작 요일), About·개인정보·면책·출처 6개국 링크, 저장 데이터 초기화 |

공통: **오프라인 우선 PWA**(`sw.js`가 앱 셸 + 공휴일 JSON 18개 파일을 `cache:"reload"`로 선캐시, `manifest.webmanifest`) · **다크 모드**(시스템 자동 + 수동 토글) · **영어/한국어 전환** · `localStorage` 저장(서버 전송 없음) · **즉시 계산**(로딩 스피너 없음).

### 광고 자리 시뮬레이션 (실제 광고 요청 없음)
- 하단 고정 배너(전 화면).
- **리워드 광고 모달 시뮬레이션**: ① 2027년 외 연도(2026·2028) **전체 목록**, ② **팀 3개국 이상 비교**, ③ **공유 카드 PNG 저장**. 3초 카운트다운 후 해당 기능만 이 세션 동안 열림.
- **핵심 결과는 항상 무료**: Top 3, 2027년 전체 목록, 2개국 팀 비교, 텍스트 공유·계획 저장은 광고로 잠그지 않음.

## 폴더 구조

```
www/                    웹 테스트판 소스 (GitHub Pages는 docs/ 를 서빙)
  index.html  privacy.html  sw.js  manifest.webmanifest  icon.svg
  css/app.css
  js/planner-core.js    연차 최적화·팀 분석·공유 텍스트 엔진 (브라우저·Node 겸용)
  js/app.js             UI 컨트롤러 (달력·공유 카드 Canvas·리워드 모달)
  data/holidays/{ISO}/{YYYY}.json   6개국 × 3개년 = 18개 파일
tests/planner-core.test.js  Node 단위 테스트 (외부 의존성 없음)
docs/                   www/ 복사본 + .nojekyll (GitHub Pages branch main / docs)
```

## 공휴일 데이터 검증 범위 (6개국 × 2026~2028 = 18파일)

| 국가 | 2026 | 2027 | 2028 | 공휴일 수 (2026/2027/2028) | 1차 출처 |
| --- | --- | --- | --- | --- | --- |
| **KR** | official | official | estimated | 22 / 24 / 18 | 관공서의 공휴일에 관한 규정 · 우주항공청 「2027년 월력요항」·한국천문연구원 달력자료 · 인사혁신처 |
| **US** | official | official | official | 11 / 12 / 10 | OPM Federal Holidays (2026–2028 schedules) |
| **GB** | official | official | official | 8 / 8 / 8 | GOV.UK bank-holidays.json (england-and-wales) |
| **JP** | official | official | estimated | 18 / 17 / 16 | 内閣府 国民の祝日 · 国立天文台 令和9年暦要項 |
| **CA** | official | estimated | estimated | 13 / 15 / 15 | Canada.ca/CRA Public holidays 2026 · Canada Labour Code s.166 / Holidays Act 규칙 |
| **AU** | official | official | estimated | 12 / 13 / 11 | Fair Work Ombudsman 공휴일 목록 · Queensland Government 2026–2029 |

- 각 파일: `status: official|estimated|tentative`, `checked: 2026-12-22`, `reviewDue: 2027-01-15`, `sources[]`(URL·확인일), `holidays[]`(`date`, `name`, `localName`, `type: public|substitute|temporary|observance`, `substitute`, `regional`, `note`, `weekday`), `notes`.
- **반영한 주요 변경**: KR 2026년부터 **노동절(5/1)·제헌절(7/17)** 공휴일 지정(대체공휴일 대상) — 2026·2027년 반영, 2028년 KASI 잠정 달력의 **국회의원선거일(4/12)·개천절 대체공휴일(10/5)** 반영. JP 2026년 9/22 国民の休日, 振替休日 포함. US 2027-12-31(2028 신정 observed) 포함, 2027/2028 observed 대체 반영. GB 스코틀랜드·북아일랜드 차이는 notes로 안내. CA 2026 CRA 목록(Easter Monday·Civic Holiday 포함), 2027/2028은 규칙 계산 추정. AU는 전국 공통 공휴일 기준 + 주별 차이 notes.
- **주의 문구 고정**: 음력(설·추석·부처님오신날)·대체·임시공휴일·선거일은 확정 발표 시 바뀔 수 있음, 2028년은 추정치(JP 내각부 2027년 2월 발표, KR 월력요항 공식 발표 전), 공휴일이 회사 휴무를 보장하지 않음.

## 알고리즘 (`js/planner-core.js`)

- 입력: 공휴일 집합 `H`(로드된 3개년 통합, 연도 경계 포함), 주말 `W`(Sat·Sun), 연차 예산 `B`(0~15), 대상 연도 `Y`.
- `buildWindows`: 전년 12/20~다음 해 1/10 달력에서 휴식일(주말∪공휴일)로 시작·끝나는 창을 생성(창 안 근무일 수 ≤ B, 대상 연도와 겹침, 공휴일 없는 순수 주말 제외, 더 긴 창에 포함되는 지배 창 제거). 각 창: `totalDays`, `ptoDays`, `ptoDates`, `efficiency = totalDays/ptoDays`, `holidays`, `weekendDays`, `crossesYear`.
- `bestPlan`: 겹치지 않는 창 부분집합을 **가중 구간 스케줄링 DP**로 골라 총 휴식일 최대(동률 시 연차 적게).
- `topWindows`: 총 휴식일 → 효율 → 이른 날짜 우선 Top 3. 정렬: total / efficiency / date.
- `teamAnalysis`: 선택 국가의 공통 공휴일(`common`), 한쪽만 쉬는 날(`gaps`), 국가×월 공휴일 수(`monthCount`).
- `shareText` / `share card`: 텍스트 공유(`navigator.share` → 클립보드 대체) + Canvas 1080×1080 PNG(다운로드 링크·모달 미리보기).

## 테스트

```bash
node tests/planner-core.test.js   # 23 tests
```

검증 범위: 18개 공휴일 파일 스키마·확인일·출처·상태(official/estimated)·공휴일 수·모든 날짜의 요일 일치, KR/JP/US/GB 스팟 체크(대체공휴일 7일·Golden Week·연도 경계), 합성 케이스(수요일 공휴일 → B=2 5일 창/ B=4 9일 창, 겹침 방지 DP, 불변식), 실데이터 결과(KR 2027 B=3 → 9일 3개 창·추석 2일 연차 9일 효율 4.5, JP B=3 → 4/29~5/9 11일, GB/US 연말 10일 창), 0~15 예산 전 조합 무오류, 정렬, 공유 텍스트, 팀 분석(한·미 공통 1/1·10/11, 3개국 공백).

## 배포

GitHub Pages: `ones4u/longweekend-app` → branch `main`, folder `/docs`. `www/` 수정 후 `docs/`에 복사해 커밋한다.

## 다음 단계 (이번 범위 밖)

- Android Kotlin WebView 래퍼(`WebViewAssetLoader` 오프라인 번들), AdMob(배너·전면 every_n=4 / 180 s·리워드·UMP), `app-ads.txt`, 스토어 자산.
- Tier 2 국가(DE 주별, FR, ES, IT, NL, IN, SG, NZ), 2029+ 연도, 이미 정해진 연차/여행 날짜 반영, 공휴일 알림, 제휴(항공·호텔·투어) 링크.
