#!/usr/bin/env bash
# Vercel 빌드 기계에서 설치 단계에 한 번 도는 순서입니다 (lessons/vercel.json 의 installCommand).
# 내 컴퓨터와 GitHub Actions 에서는 쓰지 않습니다 (README 의 설치 순서와 .github/workflows/lessons-ci.yml 을 따릅니다).
#
# 하는 일
#  1. npm 꾸러미를 깝니다.
#  2. 발표 자료(PPTX)를 만드는 파이썬 꾸러미를 .venv 에 깝니다 (빌드 기계의 파이썬은 바로 pip install 을 받지 않습니다). PYTHON=.venv/bin/python 으로 씁니다.
#  3. 인쇄물(PDF)과 미리보기 그림을 찍는 Chromium 을 깝니다. 빌드 기계(Amazon Linux)에는 Chromium 이 기대는
#     시스템 라이브러리가 빠져 있어 dnf 로 먼저 채웁니다. Playwright 의 --with-deps 는 이 배포판을 모릅니다.
#  4. 그래도 빠진 라이브러리가 있으면 이름을 찍습니다 (빌드는 3단계 'PDF 만들기'에서 멈춥니다).
set -euo pipefail

npm ci

python3 -m venv .venv
.venv/bin/pip install -q -r generators/pptx/requirements.txt

if command -v dnf >/dev/null 2>&1; then
  # strict=0: 이름이 바뀌어 없는 꾸러미는 건너뛰고 나머지를 깝니다
  dnf install -y -q --setopt=strict=0 \
    alsa-lib atk at-spi2-atk at-spi2-core cairo cups-libs dbus-libs expat \
    libdrm libX11 libxcb libXcomposite libXdamage libXext libXfixes \
    libxkbcommon libXrandr mesa-libgbm nspr nss pango \
    || echo "dnf 로 시스템 라이브러리를 깔지 못했습니다. 아래 '빠진 라이브러리'를 봅니다."
fi

npx playwright install chromium

browsers="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
while IFS= read -r bin; do
  missing="$(ldd "$bin" 2>/dev/null | grep 'not found' || true)"
  if [ -n "$missing" ]; then
    echo "빠진 라이브러리 ($bin):"
    echo "$missing"
  fi
done < <(find "$browsers" -type f \( -name headless_shell -o -name chrome-headless-shell -o -name chrome \) 2>/dev/null)

echo "설치를 마쳤습니다."
