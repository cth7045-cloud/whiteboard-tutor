# 렌더(클라우드)에서 튜터 서버를 돌리는 설정.
# 파이썬은 그래프 계산(sympy)에만 쓴다. 목소리(F1·M1)는 학생 기기가 만든다 (voicekit.js)
FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip \
 && rm -rf /var/lib/apt/lists/*
COPY requirements-cloud.txt /tmp/
RUN pip3 install --no-cache-dir --break-system-packages -r /tmp/requirements-cloud.txt
WORKDIR /app
COPY . .
ENV TUTOR_PYTHON=/usr/bin/python3 PYTHONIOENCODING=utf-8
CMD ["node", "server.mjs", "--no-open"]
