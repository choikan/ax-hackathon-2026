"""이미지 판독 단위 → 영수증 필드. 공급자는 환경변수 VLM_PROVIDER(compat|openai|gemini)로 고른다.
기본값은 사내 LLM(compat). 외부 서비스는 운영진이 승인한 경우에만 명시적으로 켠다."""
import os, re, io, time, json, base64, mimetypes
try:
    from dotenv import load_dotenv; load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env"))
except ImportError:
    pass

PROMPT = """너는 한국 영수증 판독기다. 이미지에 영수증이 여러 장 있을 수 있다(회전, 겹침 포함).
보이는 영수증마다 아래 JSON 객체를 만들어 {"receipts":[...]} 하나만 출력한다.
규칙:
- 금액은 원 단위 정수. 읽을 수 없으면 null (0으로 채우지 말 것).
- total: 실제 결제 총액(카드 매출, 합계금액). supply: 과세물품가액 또는 공급가액. vat: 부가세. 
  tax_free: 면세물품가액(없으면 0). bag_fee: 봉투값 등 별도 금액(없으면 0).
- 카드 승인 내역에 공급가(판매금액)와 부가세가 따로 찍혀 있으면 상품 합계 쪽 값보다 그 값을 쓴다.
- 한 영수증을 여러 카드로 나눠 결제했으면 카드 승인 건마다 객체를 하나씩 만들고, 금액은 그 승인 건의 값을 쓴다.
- pay_date: YYYY-MM-DD (판매일이나 승인일). vendor: 상호(가맹점명). biz_no: 사업자번호 숫자 10자리.
- approval_no: 카드 승인번호만. 주문번호, 영수증번호 아님.
- 카드번호, 카드 소유자 이름은 절대 출력하지 않는다.
- 손글씨 메모(용도, 동반자)는 memo에 짧게.
- position: 이미지 안 위치를 "좌상","우하" 같은 말로.
- confidence: "high" 또는 "low" (흐리거나 잘린 경우 low).
{"receipts":[{"vendor":"","biz_no":"","pay_date":"","total":0,"supply":0,"vat":0,"tax_free":0,"bag_fee":0,"approval_no":"","memo":"","position":"","confidence":"high"}]}"""

RECEIPT_SCHEMA = {"type": "object", "properties": {"receipts": {"type": "array", "items": {
    "type": "object", "properties": {
        "vendor": {"type": ["string", "null"]}, "biz_no": {"type": ["string", "null"]},
        "pay_date": {"type": ["string", "null"]}, "total": {"type": ["integer", "null"]},
        "supply": {"type": ["integer", "null"]}, "vat": {"type": ["integer", "null"]},
        "tax_free": {"type": ["integer", "null"]}, "bag_fee": {"type": ["integer", "null"]},
        "approval_no": {"type": ["string", "null"]}, "memo": {"type": ["string", "null"]},
        "position": {"type": ["string", "null"]}, "confidence": {"type": "string", "enum": ["high", "low"]}},
    "required": ["vendor", "pay_date", "total", "supply", "vat", "confidence"]}}},
    "required": ["receipts"]}

def _b64(path, max_side=1600):
    """긴 변 1600px로 줄여서 JPEG base64 (사내 서버 권장)"""
    from PIL import Image
    im = Image.open(path).convert("RGB")
    if max(im.size) > max_side:
        im.thumbnail((max_side, max_side))
    buf = io.BytesIO(); im.save(buf, "JPEG", quality=90)
    return base64.b64encode(buf.getvalue()).decode()

USAGE = {"calls": 0, "input": 0, "output": 0}    # 이번 실행에서 쓴 OpenAI 토큰 (비용 확인용)
DEFAULT_MODEL = {"openai": "gpt-6.1-terra", "gemini": "gemini-3.5-flash-lite", "compat": "qwen3.5:27b"}

def current():
    """지금 설정된 (공급자, 모델)"""
    provider = os.getenv("VLM_PROVIDER") or "compat"
    return provider, os.getenv("VLM_MODEL") or DEFAULT_MODEL.get(provider)

def approved_provider():
    """실제 자료는 명시한 사내 LLM 주소에서만 판독한다. 데모 외부 호출은 별도 가상자료 테스트 허용 시만."""
    mode = os.getenv("AX_VERIFY_MODE", "locked")
    provider, _ = current()
    if mode == "private":
        base = (os.getenv("LLM_BASE_URL") or "").rstrip("/")
        approved = (os.getenv("AX_APPROVED_LLM_BASE_URL") or "").rstrip("/")
        return provider == "compat" and bool(base and base == approved and (os.getenv("LLM_KEY") or os.getenv("LLM_API_KEY")))
    if mode == "demo":
        return os.getenv("AX_ALLOW_SYNTHETIC_EXTERNAL_AI") == "1" and provider in ("openai", "gemini")
    return False

def read_image(path, hint=None):
    if not approved_provider():
        raise ValueError("승인된 AI 환경을 설정해 주세요.")
    provider, model = current()
    prompt = PROMPT + (f"\n참고 라벨(사용자가 적은 메모, 틀릴 수 있음): {hint}" if hint else "")
    mime = "image/jpeg"  # _b64가 항상 JPEG로 변환
    if provider == "openai":
        from openai import OpenAI
        # 한도 초과나 혼잡은 SDK가 쉬었다 다시 시도한다. gpt-5 이후 모델은 temperature를 받지 않는다
        kw = dict(temperature=0) if model.startswith("gpt-4") else {}
        r = OpenAI(timeout=90, max_retries=8).chat.completions.create(
            model=model, **kw,
            response_format={"type": "json_object"},
            messages=[{"role": "user", "content": [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{_b64(path)}", "detail": "high"}}]}])
        if r.usage:
            USAGE["calls"] += 1; USAGE["input"] += r.usage.prompt_tokens; USAGE["output"] += r.usage.completion_tokens
        txt = r.choices[0].message.content
    elif provider == "gemini":
        from google import genai
        from google.genai import types
        c = genai.Client(http_options=types.HttpOptions(timeout=60_000))
        for attempt in range(4):
            try:
                r = c.models.generate_content(
                    model=model,
                    contents=[types.Part.from_bytes(data=base64.b64decode(_b64(path)), mime_type=mime), prompt],
                    config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0))
                break
            except Exception as e:      # 사용량 한도(429)나 혼잡(5xx), 시간 초과만 쉬었다 다시 시도
                busy = getattr(e, "code", None) in (429, 500, 503, 504) or "timeout" in type(e).__name__.lower()
                if not busy or attempt == 3: raise
                time.sleep(5 * 2 ** attempt)
        txt = r.text
    elif provider == "compat":
        # 사내 LLM (OpenAI 형식). 최종 평가 때만 사용. 사내 Wi-Fi enscape24에서만 접속됨
        from openai import OpenAI
        cli = OpenAI(base_url=os.getenv("LLM_BASE_URL") or "http://192.168.51.238/llm/v1",
                     api_key=os.getenv("LLM_KEY") or os.getenv("LLM_API_KEY"), timeout=120)
        if os.getenv("LLM_VISION", "1") == "1":
            content = [{"type": "text", "text": prompt},
                       {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{_b64(path)}"}}]
        else:
            content = prompt + "\n\n[OCR 결과, 줄 단위]\n" + ocr_text(path)
        kw = dict(model=model, temperature=0, messages=[{"role": "user", "content": content}],
                  extra_body={"reasoning_effort": "none"},   # 생각 끄기: 10초 → 1초
                  response_format={"type": "json_schema", "json_schema": {"name": "receipts", "schema": RECEIPT_SCHEMA}})
        txt = None
        for attempt in range(3):   # 서버가 1건씩 처리하므로 실패 시 잠깐 기다렸다 재시도
            try:
                txt = cli.chat.completions.create(**kw).choices[0].message.content; break
            except Exception as e:
                if "response_format" in str(e) or "json_schema" in str(e): kw.pop("response_format", None)
                time.sleep(3 * (attempt + 1))
        if txt is None: return [dict(confidence="low", error="사내 LLM 응답 없음")]
    else:
        raise ValueError(provider)
    return parse_json(txt)

def parse_json(txt):
    """코드블록, 앞뒤 설명문, <think> 태그가 섞여 와도 JSON만 꺼낸다"""
    txt = re.sub(r"<think>.*?</think>", "", txt or "", flags=re.S)
    m = re.search(r"\{.*\}", txt, flags=re.S)
    if not m: return [dict(confidence="low", error="판독 실패")]
    try:
        d = json.loads(m.group(0)) if m else {}
        rs = d.get("receipts", d if isinstance(d, list) else [])
        return rs if isinstance(rs, list) else [rs]
    except Exception:
        return [dict(confidence="low", error="판독 실패")]

_ocr = None
def ocr_text(path):
    """텍스트 전용 LLM용 로컬 OCR (pip install paddleocr paddlepaddle)"""
    global _ocr
    from paddleocr import PaddleOCR
    if _ocr is None: _ocr = PaddleOCR(lang="korean", use_angle_cls=True)
    res = _ocr.ocr(path)
    lines = []
    for page in res or []:
        for item in page or []:
            try: lines.append(item[1][0])
            except Exception: pass
    return "\n".join(lines)
