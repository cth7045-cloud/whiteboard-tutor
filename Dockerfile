# 렌더(클라우드)에서 튜터 서버를 돌리는 설정.
# 목소리: 제미나이 목소리 + 기기 목소리. Supertonic(무료 목소리)은 모델이 커서(약 400MB) 무료 서버 메모리에 안 들어가 뺐다.
# 파이썬은 그래프 계산(sympy)과 제미나이 목소리에 쓴다.
FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip \
 && rm -rf /var/lib/apt/lists/*
COPY requirements-cloud.txt /tmp/
RUN pip3 install --no-cache-dir --break-system-packages -r /tmp/requirements-cloud.txt
WORKDIR /app
COPY . .
ENV TUTOR_PYTHON=/usr/bin/python3 PYTHONIOENCODING=utf-8
CMD ["node", "server.mjs", "--no-open"]
