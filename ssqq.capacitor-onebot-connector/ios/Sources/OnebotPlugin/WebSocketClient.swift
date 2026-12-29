import Foundation

// One transport attempt. Lifecycle, timeouts and retry belong to Connector.
// All mutable state and event delivery are serialized on the main queue.
@available(iOS 14.0, *)
final class WebSocketClient {
    let id: String
    private let task: URLSessionWebSocketTask
    private let emit: (String, String) -> Void
    private var ended = false

    init(url: URL, id: String, emit: @escaping (String, String) -> Void) {
        self.id = id
        self.emit = emit
        task = URLSession.shared.webSocketTask(with: url)
    }

    func connect() {
        task.resume()
        task.sendPing { [weak self] error in
            DispatchQueue.main.async {
                guard let self = self, !self.ended else { return }
                guard error == nil else { return self.fail() }
                self.emit("onopen", "{}")
                self.receive()
            }
        }
    }

    func sendMessage(_ message: String) {
        task.send(.string(message)) { [weak self] error in
            if error != nil {
                DispatchQueue.main.async { self?.fail() }
            }
        }
    }

    private func receive() {
        task.receive { [weak self] result in
            DispatchQueue.main.async {
                guard let self = self, !self.ended else { return }
                switch result {
                case .success(let message):
                    if case .string(let text) = message { self.emit("onmessage", text) }
                    self.receive()
                case .failure:
                    self.fail()
                }
            }
        }
    }

    private func fail() {
        guard !ended else { return }
        let code = task.closeCode.rawValue
        disconnect()
        emit("onclose", "{\"code\":\(code == 0 ? 1006 : code)}")
    }

    func disconnect() {
        ended = true
        task.cancel(with: .normalClosure, reason: nil)
    }
}
