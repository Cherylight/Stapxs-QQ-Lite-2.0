"""Run against the built app on port 5173 with Python Playwright and Chromium.

The socket is intercepted locally. No OneBot backend or credentials are needed.
"""
import json
import shutil

from playwright.sync_api import expect, sync_playwright


def check_recovery(page):
    sockets = []
    calls = []
    account = 12345
    unresponsive = None
    held = []
    pause_login = False
    pause_history = False
    latest = 20
    recent = [1001, 1002]
    previews = {1001: 101, 1002: 102, 1003: 103, 1004: 104}
    preview_calls = []
    recent_params = []
    delayed_preview = None

    def history_item(i):
        return dict(message_id=i, real_seq=i, time=1700000000 + i, post_type="message",
                    message_type="private", user_id=98765, target_id=12345,
                    sender=dict(user_id=98765, nickname="Test"),
                    message=[dict(type="text", data=dict(text=f"history {i}"))],
                    raw_message=f"history {i}")

    def handle(socket):
        sockets.append(socket)

        def reply(message):
            request = json.loads(message)
            calls.append(request["action"])
            if socket is unresponsive:
                return
            if request["action"] == "get_recent_contact":
                recent_params.append(request["params"])
                data = [dict(peerUin=str(i), chatType=2 if i == 1004 else 1, peerName=f"Name{i}",
                             msgTime=1700000000 + previews[i]) for i in recent]
                socket.send(json.dumps(dict(status="ok", retcode=0, data=data, echo=request["echo"])))
                return
            if request["action"] in ("get_friend_msg_history", "get_group_msg_history") and request["params"]["count"] == 1:
                peer = request["params"]["user_id"]
                preview_calls.append((peer, request["action"], request["params"]))
                item = dict(history_item(previews[peer]), user_id=peer, sender=dict(user_id=peer, nickname="Test"))
                if peer == 1004:
                    item.update(group_id=peer, message_type="group")
                response = json.dumps(dict(status="ok", retcode=0, data=dict(messages=[item]), echo=request["echo"]))
                if peer == delayed_preview:
                    held.append((socket, response))
                else:
                    socket.send(response)
                return
            if request["action"] == "get_friend_msg_history":
                end = int(request["params"].get("message_seq") or request["params"].get("message_id") or latest)
                count = request["params"]["count"]
                items = [history_item(i) for i in range(max(1, end - count + 1), end + 1)]
                response = json.dumps(dict(status="ok", retcode=0, data=dict(messages=items), echo=request["echo"]))
                if pause_history:
                    held.append((socket, response))
                else:
                    socket.send(response)
                return
            data = {
                "get_version_info": {"app_name": "NapCat.Onebot", "app_version": "4.0"},
                "get_login_info": {"user_id": account, "nickname": "Smoke"},
                "get_friends_with_category": [
                    {"buddyList": [dict(user_id=i, nickname=f"Name{i}", remark="") for i in (98765, 1001, 1002)]}
                ],
            }.get(request["action"], [])
            response = json.dumps(dict(status="ok", retcode=0, data=data, echo=request["echo"]))
            if pause_login and request["action"] == "get_login_info":
                held.append((socket, response))
            else:
                socket.send(response)

        socket.on_message(reply)

    def hide(hidden):
        page.evaluate("""hidden => {
            Object.defineProperty(document, 'hidden', {value: hidden, configurable: true})
            document.dispatchEvent(new Event('visibilitychange'))
        }""", hidden)

    def cycle(disconnect):
        hide(True)
        if disconnect:
            sockets[-1].close(code=1001)
            page.wait_for_timeout(100)
        hide(False)
        page.evaluate("window.dispatchEvent(new Event('pageshow'))")
        page.wait_for_timeout(600)

    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith("http://127.0.0.1:5173/") else route.abort())
    page.route_web_socket("**/*", handle)
    page.goto("http://127.0.0.1:5173/")
    address = page.locator("#sev_address")
    address.fill("ws://localhost:9876")
    connect = page.locator("#connect_btn")
    connect.evaluate("button => button.click()")
    expect(page.locator("#bar-msg")).to_have_class("active")
    # Preserve a session outside the window, update an existing contact, and
    # create missing private/group contacts without reloading the address book.
    def entry(peer):
        return page.locator(f"#messageTab #user-{peer}")

    expect(entry(1001)).to_contain_text("history 101")
    expect(entry(1002)).to_contain_text("history 102")
    initial = next(params for peer, _, params in preview_calls if peer == 1001)
    preview_calls.clear()
    recent = [1001, 1003, 1003, 1004]
    previews[1001] = 105
    cycle(True)
    assert recent_params[-1] == recent_params[0] == {}
    assert sorted(peer for peer, _, _ in preview_calls) == [1001, 1003, 1004]
    assert next(params for peer, _, params in preview_calls if peer == 1001) == initial
    expect(entry(1001)).to_contain_text("history 105")
    expect(entry(1002)).to_contain_text("history 102")
    expect(entry(1003)).to_contain_text("history 103")
    expect(entry(1004)).to_contain_text("history 104")
    expect(entry(1001).locator(".new")).to_have_count(1)
    expect(entry(1002).locator(".new")).to_have_count(0)
    delayed_preview = 1001
    recent = [1001]
    cycle(False)
    socket, response = held.pop()
    socket.send(json.dumps(dict(history_item(106), self_id=account, user_id=1001,
                                sender=dict(user_id=1001, nickname="Test"))))
    expect(entry(1001)).to_contain_text("history 106")
    socket.send(response)
    page.wait_for_timeout(200)
    expect(entry(1001)).to_contain_text("history 106")
    # A response from a previous foreground cycle on the same socket must
    # not update the map, even if the next window does not include that peer.
    delayed_preview = 1003
    previews[1003] = 107
    recent = [1003]
    cycle(False)
    socket, response = held.pop()
    recent = []
    cycle(False)
    socket.send(response)
    page.wait_for_timeout(200)
    expect(entry(1003)).to_contain_text("history 103")
    expect(entry(1002)).to_contain_text("history 102")
    expect(entry(1003)).to_have_count(1)
    assert calls.count("get_version_info") == 1
    initial_sockets = len(sockets)
    calls.clear()
    friends = page.locator("#bar-friends")
    friends.evaluate("button => button.click()")
    for disconnected in (False, True, False):
        cycle(disconnected)
        expect(friends).to_have_class("active")
    assert len(sockets) == initial_sockets + 1
    assert calls.count("get_login_info") == 3
    assert calls.count("get_version_info") == 0

    # Open a chat while the new socket is still verifying the account.
    pause_login = True
    cycle(True)
    page.locator("#user-98765").first.evaluate("item => item.click()")
    assert "get_friend_msg_history" not in calls
    pause_login = False
    socket, response = held.pop()
    socket.send(response)
    expect(page.locator("#chat-20")).to_have_count(1)
    assert calls.count("get_friend_msg_history") == 1
    field = page.locator("#main-input-ex,#main-input").first
    field.evaluate("""element => {
        element.value = 'keep draft'
        element.dispatchEvent(new Event('input'))
    }""")
    page.wait_for_timeout(600)
    pan = page.locator("#msgPan")
    pan.evaluate("el => el.scrollTop = 125")
    page.wait_for_timeout(350)
    before = pan.evaluate("el => el.scrollTop")
    assert before > 0
    latest = 85
    cycle(True)
    expect(page.locator("#chat-85")).to_have_count(1)
    expect(page.locator("#chat-1")).to_have_count(1)
    expect(page.locator(".new-msg span")).to_have_text("65")
    assert abs(pan.evaluate("el => el.scrollTop") - before) <= 2
    cycle(False)
    expect(page.locator(".new-msg span")).to_have_text("65")
    # Live delivery races the history response and overlaps its newest ID.
    latest = 90
    pause_history = True
    cycle(True)
    socket, response = held.pop()
    socket.send(json.dumps(dict(history_item(90), self_id=account)))
    expect(page.locator(".new-msg span")).to_have_text("66")
    pause_history = False
    socket.send(response)
    expect(page.locator(".new-msg span")).to_have_text("70")
    expect(page.locator("#chat-90")).to_have_count(1)
    assert abs(pan.evaluate("el => el.scrollTop") - before) <= 2
    page.locator(".new-msg").evaluate("el => el.click()")
    expect(page.locator(".new-msg span")).to_have_count(0)
    expect(field).to_have_value("keep draft")
    expect(page.locator(".connection-notice")).to_have_count(0)
    latest = 93
    cycle(True)
    expect(page.locator("#chat-93")).to_have_count(1)
    expect(page.locator(".new-msg span")).to_have_count(0)
    page.wait_for_function("""() => {
        const pan = document.querySelector('#msgPan')
        return pan.scrollHeight - pan.clientHeight - pan.scrollTop < 25
    }""", timeout=3000)

    # A socket can look open while its route is dead. A missing echo must
    # produce one delayed notice, then a replacement without replaying writes.
    unresponsive = sockets[-1]
    previous = len(sockets)
    cycle(False)
    notice = page.locator(".connection-notice")
    expect(notice).to_have_count(1, timeout=4000)
    expect(notice).to_have_count(0, timeout=9000)
    assert len(sockets) == previous + 1
    expect(field).to_have_value("keep draft")
    assert "send_msg" not in calls

    page.reload()
    expect(address).to_have_value("ws://localhost:9876/")
    connect.evaluate("button => button.click()")
    expect(field).to_have_count(1)
    account = 54321
    cycle(True)
    expect(field).to_have_count(0)
    assert page.evaluate("sessionStorage.getItem('onebot:last-view')") is None


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
        check_recovery(browser.new_page(service_workers="block", viewport={"width": 390, "height": 844}))
        browser.close()
