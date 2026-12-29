import Foundation
import Network
import os

@available(iOS 14.0, *)
@objc public class Onebot: NSObject {

    // 需要返回 type 和 data 两个字段
    var onEvent: ((String, String) -> Void)?
    var onOptionEvent: ((String, String) -> Void)?

    private var client: WebSocketClient?

    var onSocketEvent: ((String, String, String) -> Void)?

    func connect(_ address: String, id: String) -> Bool {
        guard let url = URL(string: address), let scheme = url.scheme,
              ["ws", "wss"].contains(scheme), url.host != nil else { return false }
        client?.disconnect()
        let next = WebSocketClient(url: url, id: id) { [weak self] type, data in
            guard let self = self, self.client?.id == id else { return }
            if type == "onclose" { self.client = nil }
            self.onSocketEvent?(id, type, data)
        }
        client = next
        next.connect()
        return true
    }

    func send(_ data: String, id: String) -> Bool {
        guard let active = client, active.id == id else { return false }
        active.sendMessage(data)
        return true
    }

    func close(id: String) {
        guard client?.id == id else { return }
        client?.disconnect()
        client = nil
    }

    @objc public func findService() {
        DispatchQueue.global().async {
            Task {
                let lanScanner = LANScanner(onEvent: { type, data in
                if let onEvent = self.onEvent {
                    onEvent(type, data)
                }
            })
                await lanScanner.scanCurrentLAN()
            }
        }
    }

    @objc public func changeIcon(_ name: String) {
        DispatchQueue.main.async {
            let logger = Logger()
            logger.debug("更新图标名：\(name)")
            if UIApplication.shared.supportsAlternateIcons {
                UIApplication.shared.setAlternateIconName(name.isEmpty ? nil : name) { error in
                    if let error = error {
                        logger.error("更新图标失败：\(error.localizedDescription)")
                    }
                }
            }
        }
    }

    @objc public func getUsedIcon(_ send: @escaping ((String) -> Void)) {
        DispatchQueue.main.async {
            send(UIApplication.shared.alternateIconName ?? "")
        }
    }
}
