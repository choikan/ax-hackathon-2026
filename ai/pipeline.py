"""전체 실행: python pipeline.py 전표.xlsx 영수증파일들... → out/result.json
VLM 결과는 out/vlm_cache_공급자_모델.json에 캐시해서 같은 이미지를 두 번 보내지 않는다."""
import sys, os, re, json, time, uuid, threading
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from erp_parse import parse
from extract import extract
from match import match_voucher

OUT = os.path.join(ROOT, "data", "private", "out"); os.makedirs(OUT, exist_ok=True)

SAVING = threading.Lock()

def write_json(path, data, **kw):
    """임시 파일에 쓰고 바꿔 끼운다. 동시에 읽는 요청이 쓰다 만 파일을 보지 않는다"""
    tmp = f"{path}.{uuid.uuid4().hex[:8]}.tmp"
    with open(tmp, "w", encoding="utf-8") as f: json.dump(data, f, ensure_ascii=False, **kw)
    for i in range(20):
        try: return os.replace(tmp, path)
        except PermissionError: time.sleep(0.05)    # 윈도우: 누가 읽는 중이면 잠깐 기다린다
    os.remove(tmp)      # 저장은 못 해도 이번 검증 결과에는 영향이 없다

def load_cache(path):
    if not os.path.exists(path): return {}
    with open(path, encoding="utf-8") as f: return json.load(f)

def remember(path, key, value):
    """동시에 도는 다른 검증이 저장한 값을 지우지 않도록 최신 파일에 더한다"""
    with SAVING: write_json(path, {**load_cache(path), key: value})

def cache_path():
    """AI마다 캐시를 따로 둔다. 섞이면 AI를 바꿔도 이전 AI의 판독값이 나온다"""
    from vlm import current
    return os.path.join(OUT, "vlm_cache_" + re.sub(r"[^\w.-]", "_", "_".join(map(str, current()))) + ".json")

def guess_voucher(erp, units, reads):
    """파일명에 전표번호가 없으면 금액과 결제일이 함께 맞는 영수증이 가장 많은 전표로 연결한다.
    절반 이상 맞고 1등이 하나일 때만. 애매하면 비워 두어 사람이 확인하게 한다"""
    for src in {u["source"] for u in units if not u["voucher"]}:
        mine = [u for u in units if u["source"] == src and not u["voucher"]]
        rs = [r for u in mine for r in ([u["fields"]] if u["kind"] == "text" else reads[u["sha1"]])]
        have = Counter((r["pay_date"], r["total"]) for r in rs if r.get("pay_date") and r.get("total"))
        hits = sorted(((sum((have & Counter((t["date"], t["total"]) for t in x["txs"])).values()), v) for v, x in erp.items()), reverse=True)
        if not hits or hits[0][0] * 2 < max(1, sum(have.values())) or (len(hits) > 1 and hits[0][0] == hits[1][0]): continue
        for u in mine: u.update(voucher=hits[0][1], guessed=f"{src}: 파일명에 전표번호가 없어, 금액과 날짜가 맞는 영수증 {hits[0][0]}/{sum(have.values())}장을 근거로 이 전표에 연결했습니다")

def _build(erp, units, reads):
    receipts_by_v, seen_img = {}, set()
    for u in units:
        if u["kind"] == "text":
            rs = [u["fields"]]
        else:
            if u["sha1"] in seen_img: continue      # 같은 사진이 다른 파일에 또 있으면 중복 집계 방지
            seen_img.add(u["sha1"]); 
            rs = reads[u["sha1"]]
        for k, r in enumerate(rs, 1):
            r = dict(r, _unit=u["sha1"] if u["kind"] == "image" else None, _no=k - 1, source=u["source"], loc=u["loc"] + (f"-{k}" if len(rs) > 1 else ""), file=u.get("file"))
            receipts_by_v.setdefault(u["voucher"], []).append(r)
    result = []
    for v in list(erp) + [v for v in receipts_by_v if v not in erp]:
        info = erp.get(v) or dict(txs=[], payable_total=None, sum_total=0)
        recs = receipts_by_v.get(v, [])
        warnings = sorted({u["guessed"] for u in units if u["voucher"] == v and u.get("guessed")})
        if v not in erp: warnings.append("전표 엑셀에 이 전표번호가 없습니다" if v else "파일명에서 전표번호를 찾지 못했습니다")
        if info["payable_total"] is not None and info["payable_total"] != info["sum_total"]:
            warnings.append(f"건별 합계 {info['sum_total']:,}원과 미지급금 합계 {info['payable_total']:,}원이 다릅니다")
        if not recs:
            warnings.append("올린 파일 중 이 전표번호의 영수증이 없습니다")
            res, dup = match_voucher([], info["txs"])
        else:
            res, dup = match_voucher(recs, info["txs"], unread=sum(1 for r in recs if r.get("error")))
            # 겹쳐 찍힌 사진에서 뒤쪽 영수증의 일부만 읽힌 조각. 같은 사진에 온전한 영수증이 있을 때만 제외하고 위치를 남긴다
            whole = lambda r: r.get("total") is not None and bool(r.get("pay_date"))
            full = {r["_unit"] for r in recs if r["_unit"] and whole(r)}
            frag = [x for x in res if x["tx"] is None and not recs[x["receipt"]].get("error")
                    and not whole(recs[x["receipt"]]) and recs[x["receipt"]]["_unit"] in full]
            if frag:
                res = [x for x in res if x not in frag]
                warnings.append(f"뒤에 겹쳐 일부만 보이는 영수증 조각 {len(frag)}개는 판정에서 뺐습니다: " + ", ".join(recs[x["receipt"]]["loc"] for x in frag))
        for x in res:
            x["voucher"] = v
            x["receipt_data"] = recs[x["receipt"]] if x["receipt"] is not None else None
            x["tx_data"] = info["txs"][x["tx"]] if x["tx"] is not None else None
        result.append(dict(voucher=v, items=res, duplicates=dup, warnings=warnings,
                           payable_total=info["payable_total"], sum_total=info["sum_total"]))
    return result

def _read_all(units, cache, path, tag="", prepare=None):
    """사진 → 판독값 {sha1: [영수증]}. 같은 사진은 캐시에서 꺼낸다. tag는 다시 읽기 결과를 구분하는 표시"""
    from vlm import read_image
    todo = list({u["sha1"]: u for u in units if u["sha1"] + tag not in cache}.values())
    fresh, failed = {}, []
    def read(u):        # 한 장이 실패해도 전체 실행은 계속한다
        if len(failed) >= 3: return [dict(confidence="low", error="AI 서버 연결 실패로 중단")]
        try: rs = read_image(prepare(u["file"]) if prepare else u["file"], u.get("label"))
        except Exception as e: rs = [dict(confidence="low", error=f"AI 호출 실패({type(e).__name__} {getattr(e, 'code', '') or ''})")]
        # 연속 실패면 서버가 끊긴 것. 남은 사진마다 재시도하느라 멈추지 않게 한다
        if any("AI 호출 실패" in r.get("error", "") or "응답 없음" in r.get("error", "") for r in rs): failed.append(1)
        else: failed.clear()
        return rs
    # 사내 LLM은 한 번에 1건만 처리하므로 순차 실행, 외부 API는 병렬
    workers = 1 if (os.getenv("VLM_PROVIDER") or "compat") == "compat" else 8
    with ThreadPoolExecutor(workers) as ex:
        for u, res in zip(todo, ex.map(read, todo)):
            fresh[u["sha1"]] = res
            if not any(r.get("error") for r in res):    # 실패는 캐시하지 않아야 다음 실행에서 다시 읽는다
                cache[u["sha1"] + tag] = res
                remember(path, u["sha1"] + tag, res)
    return {u["sha1"]: cache[u["sha1"] + tag] if u["sha1"] + tag in cache else fresh[u["sha1"]] for u in units}

def _reread(units, reads, result, cache, path):
    """전표와 맞지 않은 영수증이 있는 사진만 다시 읽고, 그 영수증만 두 판독을 합친다"""
    from recheck import enhance, counterpart, combine
    doubt = {(x["receipt_data"]["_unit"], x["receipt_data"]["_no"]) for v in result for x in v["items"]
             if x["status"] != "일치" and x["receipt_data"] and x["receipt_data"].get("_unit")}
    again = _read_all([u for u in units if u["kind"] == "image" and any(u["sha1"] == s for s, _ in doubt)], cache, path, "#2", enhance)
    out = dict(reads)
    for sha, no in doubt:
        second = [r for r in again.get(sha) or [] if not r.get("error")]
        out[sha] = [combine(r, counterpart(r, second)) if k == no else r for k, r in enumerate(out[sha])]
    return out

def run(erp_path, files, use_vlm=True):
    erp = parse(erp_path, 0)
    units = [u for f in files for u in extract(f, os.path.join(OUT, "units"))]
    images = [u for u in units if u["kind"] == "image"]
    path = cache_path()
    with SAVING: cache = load_cache(path)
    if use_vlm: reads = _read_all(images, cache, path)
    else: reads = {u["sha1"]: cache.get(u["sha1"]) or [dict(confidence="low", error="AI 판독을 실행하지 않음")] for u in images}
    guess_voucher(erp, units, reads)
    result = _build(erp, units, reads)
    down = any("중단" in (r.get("error") or "") for rs in reads.values() for r in rs)   # 서버가 끊겼으면 다시 읽지 않는다
    if use_vlm and not down and not os.getenv("NO_RECHECK"):
        result = _build(erp, units, _reread(units, reads, result, cache, path))
    write_json(os.path.join(OUT, "result.json"), result, indent=1, default=str)
    return result

if __name__ == "__main__":
    r = run(sys.argv[1], sys.argv[2:], use_vlm=not os.getenv("NO_VLM"))
    for v in r:
        c = {}
        for x in v["items"]: c[x["status"]] = c.get(x["status"], 0) + 1
        print(v["voucher"], c, *v["warnings"])
    from vlm import USAGE
    if USAGE["calls"]: print("OpenAI 사용량: 사진 {calls}장, 입력 {input:,} + 출력 {output:,} 토큰".format(**USAGE))
