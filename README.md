# AI Usage — GNOME Shell extension

Ubuntu 상단바에 Claude Enterprise 사용 금액과 Codex 크레딧 사용률을 채움 캡슐로 상시 표시합니다. 5분마다 갱신하며, 클릭하면 금액·크레딧 상세, 기댓값 대비 페이스, 일평균, 한도 추이(사용량·한도 그래프와 월말 필요 한도)와 새로고침 메뉴가 열립니다.

```
[✳ (██10%      )  ◎ (█2%        )]
```

- 캡슐 채움 = 사용률. 75% 이상 노랑, 95% 이상 빨강. 오류 시 마지막 값을 반투명으로 유지.
- 페이스: 주기는 매월 1일 초기화 기준 달력 월. 기댓값 = 경과일(오늘 포함) ÷ 그달 일수, 막대 위 눈금으로 표시. 사용률이 기댓값보다 높으면 `N%p 초과`(노랑), 아니면 `N%p 여유`. 일평균 = 사용량 ÷ 경과일.
- 한도 추이: AI 하나의 이번 달 누적 사용량(파랑)과 한도(주황)를 한 그래프에 그립니다. 한도는 계단형이라 증액한 날이 보이고, 오늘 이후 한도는 흐리게 이어집니다. 점선은 지금까지의 일평균으로 계속 쓸 때의 월말 예상 사용량입니다. 그래프 아래에는
  - `월말 예상 필요 한도`: 월말 예상 사용량(= 일평균 × 그달 일수)을 달러·크레딧 단위로 올림
  - `현재 한도 $250 · $226 증액 필요`(노랑) 또는 `… · $87 여유`
  - 지금 속도로 현재 한도가 바닥나는 날(그래프의 노란 점) — 이미 넘었으면 `현재 한도 도달`, 남으면 `월말까지 현재 한도로 충분`
  - 이번 달 한도 변경 내역(`이번 달 한도 $150 → $250 · 변경 2회`, 변경이 있을 때만)
- 한도 추이 대상: 메뉴의 `한도 추이 대상`에서 고릅니다(기본 Claude). 대상 AI를 끄면 켜져 있는 AI를 따라가고, 하나만 켜 두면 이 메뉴는 숨깁니다. 터미널에서는 `gsettings --schemadir ~/.local/share/gnome-shell/extensions/ai-usage@local/schemas set org.gnome.shell.extensions.ai-usage trend-provider codex`.
- 기록: 조회에 성공할 때마다 켜져 있는 AI 모두의 사용량·한도를 `~/.local/state/ai-usage/history.json`에 하루 한 점(그날 마지막 값)으로 저장하고, 최근 3개월만 남깁니다. 설치 전이나 컴퓨터가 꺼져 있던 날은 점이 없어 앞뒤를 직선으로 잇고(월초는 0에서 시작), 한도 변경 내역은 기록을 시작한 뒤부터 보입니다.
- 표시할 AI: 메뉴의 `표시할 AI` 하위 메뉴에서 Claude / Codex를 켜고 끕니다. 끈 AI는 상단바·메뉴에서 사라지고 조회도 하지 않습니다(Codex를 끄면 `codex app-server`도 종료). 마지막 하나는 끌 수 없습니다. 터미널에서는 `gsettings --schemadir ~/.local/share/gnome-shell/extensions/ai-usage@local/schemas set org.gnome.shell.extensions.ai-usage enabled-providers "['claude']"`.

- 대상: GNOME Shell 50 (Ubuntu 26.04, Wayland). 다른 버전이면 `ai-usage@local/metadata.json`의 `shell-version`을 `gnome-shell --version` 메이저 값으로 바꾸세요.
- Claude: Claude Code 로그인 토큰(`~/.claude/.credentials.json`)으로 `api.anthropic.com/api/oauth/usage` 조회. Admin 키 불필요.
- Codex: 확장이 `codex app-server`를 자식 프로세스로 띄워 `account/rateLimits/read` 조회.

## 설치

릴리즈 zip:

```sh
gnome-extensions install --force ai-usage@local-<버전>.shell-extension.zip
# 로그아웃 → 로그인 후
gnome-extensions enable ai-usage@local
```

소스에서 (심볼릭 링크, 코드 수정 후 재로그인만 하면 반영. 설정 스키마 컴파일에 `glib-compile-schemas` 필요 — Ubuntu 기본 포함):

```sh
./install.sh
```

개발 중 테스트: `dbus-run-session gnome-shell --devkit --wayland` · 로그: `journalctl -f -o cat /usr/bin/gnome-shell`

## 상태 표시

| 상태 | 표시 |
| --- | --- |
| 0–74% | 기본 색 |
| 75–94% | 노랑 `#f5c26b` |
| 95% 이상 | 빨강 `#ff8a7a` |
| 첫 로딩 | `…` |
| 오류 | 마지막 값을 50% 투명도로 유지 (값이 없으면 `—`), 메뉴에 원인 표시 |

## 응답 필드 매핑

| 공급자 | 필드 |
| --- | --- |
| Claude | `spend.used` / `spend.limit` (`amount_minor`, `exponent`) → 없으면 `extra_usage.used_credits` / `monthly_limit` |
| Codex | `rateLimits.individualLimit.{used, limit, resetsAt}` → 없으면 `rateLimitsByLimitId.codex.individualLimit` |

> 2026-10-01 기준 실제 응답으로 확인한 것은 Max(Claude) / Plus(Codex) 계정뿐입니다. 두 계정 모두 한도 필드가 `null`이었고, Enterprise에서 값이 채워진 형태는 스키마로만 확인했습니다. Enterprise 계정에서 메뉴에 "정보 없음"이 뜨면 `lib/claude.js`, `lib/codex.js` 상단 주석의 방법으로 응답을 확인해 `lib/parse.js`를 조정하세요.

## 개발

```sh
npm test        # 순수 모듈 단위 테스트 (format / pace / parse / codexPath / providers / forecast / history)
npm run check   # GJS 모듈 문법 검사
./scripts/pack.sh 1.0.0   # dist/ai-usage@local-1.0.0.shell-extension.zip
```

릴리즈: `git tag v1.0.0 && git push origin v1.0.0` → GitHub Actions가 테스트 후 zip을 릴리즈에 첨부합니다.

디자인 시안: claude.ai/design 프로젝트 "Claude와 Codex 사용량 모니터" (`AI Usage Extension.dc.html`, `IMPLEMENTATION.md`).
