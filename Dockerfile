# 렌더(클라우드)에서 드로터(Drawtor) 서버를 돌리는 설정.
# 파이썬은 그래프 계산(sympy)에만 쓰고, 강사 음성은 server.mjs(Qwen TTS)가 생성한다.
FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip \
 && rm -rf /var/lib/apt/lists/*
COPY requirements-cloud.txt /tmp/
RUN pip3 install --no-cache-dir --break-system-packages -r /tmp/requirements-cloud.txt
WORKDIR /app
# 폴더 자체는 root 것으로 만들어지므로 node에게 넘긴다 (서버가 이 안에 파일을 쓸 수 있게)
RUN chown node:node /app
COPY --chown=node:node . .
ENV TUTOR_PYTHON=/usr/bin/python3 PYTHONIOENCODING=utf-8
USER node
CMD ["node", "server.mjs", "--no-open"]
