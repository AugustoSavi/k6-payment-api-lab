# k6-payment-api-lab

Cenários k6 da **Payment API** (`spring-payment-api-lab`, ledger append-only
sobre MariaDB + cache Redis), em repo próprio — mesmo padrão do
`karate-payment-api-lab`, para QA/performance evoluir os cenários sem tocar
no repo da aplicação nem no pipeline.

O workflow de carga do `spring-pipeline-lab` é genérico: ele recebe
`k6_repo` + `k6_script` do caller e apenas executa o cenário com
snapshots do cluster + relatório de escala.

## Cenários

| caminho                        | o que exercita                                              |
| ------------------------------ | ----------------------------------------------------------- |
| `scenarios/payment-load.js`    | arrival-rate: por iteração, POST in 10000 + POST out 2500 + GET balance (=7500), com usuário/chaves únicos |
| `scenarios/payment-smoke.js`   | 1 jornada completa (ping + in/out + saldo + extrato) — pós-deploy |

Notas:

- `RATE` é **jornadas/s**; cada jornada = 3 requisições HTTP
  (default 10/s ≈ 30 req/s no sustain).
- As escritas são lançamentos reais no ledger (append-only, sem cleanup),
  mas cada iteração usa usuário e `idempotencyKey` únicos descartáveis:
  re-rodar nunca colide nem altera saldos anteriores.
- Thresholds: `http_req_failed < 5%`, p95 < 5s, p99 < 10s, checks > 95%.

## Rodar contra o pod em execução (Galaxy A50)

NodePort não é alcançável pela tailnet neste aparelho; o caminho validado
é o túnel SSH para o NodePort 30082:

```sh
# terminal 1
ssh -p 8022 -fN -L 8082:127.0.0.1:30082 u0_a260@galaxy-a50

# terminal 2 — smoke (1 jornada)
k6 run --env BASE_URL=http://127.0.0.1:8082 scenarios/payment-smoke.js

# terminal 2 — carga curta
k6 run --env BASE_URL=http://127.0.0.1:8082 \
       --env RATE=5 --env DURATION=30s \
       scenarios/payment-load.js
```

Sem k6 instalado (Docker, a partir deste repo):

```sh
docker run --rm --network host -v "$PWD:/work" grafana/k6 run \
  --env BASE_URL=http://127.0.0.1:8082 \
  /work/scenarios/payment-smoke.js
```

## Via CI (relatório de escala)

O `load-test.yml` do repo da Payment API chama o reusable do pipeline
apontando para este repo (`k6_repo: AugustoSavi/k6-payment-api-lab`,
`k6_script: scenarios/payment-load.js`). Para o runner do GitHub alcançar
o pod, `vars.LOAD_TEST_URL` precisa ser uma URL roteável da tailnet
(ex.: forwarder socat dedicado na frente do NodePort 30082, como o
`30081` da ping-lab) — NodePort direto não responde para peers da tailnet.
