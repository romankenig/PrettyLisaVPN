FROM postgres@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/patroni
COPY requirements.txt /tmp/patroni-requirements.txt
RUN /opt/patroni/bin/pip install --no-cache-dir --require-hashes -r /tmp/patroni-requirements.txt \
    && rm /tmp/patroni-requirements.txt
ENV PATH="/opt/patroni/bin:/usr/lib/postgresql/17/bin:$PATH"
USER postgres
ENTRYPOINT ["patroni", "/etc/patroni/patroni.yml"]
