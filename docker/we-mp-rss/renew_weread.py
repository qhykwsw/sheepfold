"""wr_skey 一两天就失效，we-mp-rss 只在扫码时续期一次，所以由这个进程定时用 wr_rt 续期。"""

import os
import sqlite3
import sys
import time

import requests

sys.path.insert(0, "/app")
os.chdir("/app")

import driver.weread_qr as weread_qr  # noqa: E402
from core.config import Config  # noqa: E402
from driver.weread_qr import WereadQRLogin  # noqa: E402

# we-mp-rss 的续期代码失败时会打印响应头片段，可能带凭证
for name in ("print_info", "print_success", "print_warning", "print_error"):
    setattr(weread_qr, name, lambda *args, **kwargs: None)

LIC_PATH = "./data/wx.lic"
DB_PATH = "./data/db.db"
WEREAD_BASE = "https://weread.qq.com"
INTERVAL_SECONDS = int(os.environ.get("RENEW_INTERVAL_MINUTES", "60")) * 60


def log(message: str) -> None:
    print(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}", flush=True)


def load_weread_data() -> dict:
    data = Config(LIC_PATH).get("weread_data", {})
    return data if isinstance(data, dict) else {}


def parse_cookie(cookie: str) -> dict:
    pairs = (part.strip().split("=", 1) for part in cookie.split(";") if "=" in part)
    return {name: value for name, value in pairs}


def save_cookie(previous: str, cookies: dict) -> bool:
    """续期期间若重新扫码换了 Cookie，就不覆盖新的"""
    cfg = Config(LIC_PATH)
    data = cfg.get("weread_data", {})
    if not isinstance(data, dict) or data.get("cookie") != previous:
        return False
    data["cookie"] = "; ".join(f"{name}={value}" for name, value in cookies.items())
    cfg.set("weread_data", data)
    return True


def any_feed_id() -> str | None:
    with sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True) as db:
        row = db.execute(
            "select id from feeds where id like 'MP_WXS_%' order by id limit 1"
        ).fetchone()
    return row[0] if row else None


def can_collect(qr: WereadQRLogin, cookies: dict) -> bool | None:
    """不用 we-mp-rss 自带的书架校验：凭证照样能采集时它也会报登录超时"""
    book_id = any_feed_id()
    if not book_id:
        return None
    try:
        response = requests.get(
            f"{WEREAD_BASE}/api/mp/cover",
            params={"bookId": book_id},
            headers={
                "Cookie": "; ".join(f"{name}={value}" for name, value in cookies.items()),
                "User-Agent": qr._session.headers.get("User-Agent", ""),
                "Accept": "application/json, text/plain, */*",
                "Origin": WEREAD_BASE,
                "Referer": f"{WEREAD_BASE}/",
            },
            timeout=20,
        )
        payload = response.json()
    except (requests.RequestException, ValueError):
        return None
    if payload.get("reviewId"):
        return True
    # 只有 401 和 -2010/-2012 说明凭证失效，别的错误（比如这个号没有文章）说明不了凭证
    detail = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    code = detail.get("errcode", detail.get("errCode"))
    if response.status_code == 401 or code in (-2010, -2012):
        return False
    return None


def renew_once(qr: WereadQRLogin) -> None:
    data = load_weread_data()
    cookie = data.get("cookie", "")
    if not cookie:
        log("微信读书未登录，等待在 we-mp-rss 的「微信读书管理」扫码")
        return
    cookies = parse_cookie(cookie)

    renewed = qr._renew_cookie(cookies) if cookies.get("wr_rt") else None
    if renewed and can_collect(qr, renewed):
        if renewed == cookies or save_cookie(cookie, renewed):
            log("续期成功")
        else:
            log("续期期间重新扫码过，保留新凭证")
        return
    status = can_collect(qr, cookies)
    if status:
        log("续期失败，原凭证仍能采集")
    elif status is None:
        log("这轮校验不了（没有公众号或网络出错），下一轮再试")
    else:
        log("凭证已失效，需要在 we-mp-rss 的「微信读书管理」重新扫码")


def main() -> None:
    qr = WereadQRLogin()
    while True:
        try:
            renew_once(qr)
        except Exception as error:
            log(f"续期出错：{type(error).__name__}: {error}")
        time.sleep(INTERVAL_SECONDS)


if __name__ == "__main__":
    main()
