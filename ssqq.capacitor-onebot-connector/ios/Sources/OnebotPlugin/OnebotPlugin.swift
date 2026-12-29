import Foundation
import UIKit
import Capacitor
import os

/**
 * https://capacitorjs.com/docs/plugins/ios
 */
@available(iOS 14.0, *)
@objc(OnebotPlugin)
public class OnebotPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentInteractionControllerDelegate {
    public let identifier = "OnebotPlugin"
    public let jsName = "Onebot"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise),

        CAPPluginMethod(name: "findService", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "changeIcon", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getUsedIcon", returnType: CAPPluginReturnPromise),

        CAPPluginMethod(name: "getRelease", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSystemInfo", returnType: CAPPluginReturnPromise),

        CAPPluginMethod(name: "getFinalRedirectUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getHtml", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getApi", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openVideo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "downloadVideo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getImageData", returnType: CAPPluginReturnPromise)
    ]
    private let implementation = Onebot()
    private let logger = Logger()

    override public func load() {
        super.load()
        logger.info(" _____ _____ _____ _____ __ __  ")
        logger.info("|   __|_   _|  _  |  _  |  |  | ")
        logger.info("|__   | | | |     |   __|-   -| ")
        logger.info("|_____| |_| |__|__|__|  |__|__| CopyRight © Stapx Steve")
        logger.info("=======================================================")
        logger.info("Capacitor Onebot 基础连接器加载完成")
        logger.info("当前执行平台：iOS / iPadOS")
        logger.info("** 此插件 swift 版本代码 95% 由 Github Copilot 及 OpenAI ChatGPT 4o 生成 **")

        // 注册 implementation 的 onEvent 回调，需要判断下有没有注册过
        implementation.onSocketEvent = { [weak self] id, type, data in
            self?.notifyListeners("onebot:event", data: ["connectionId": id, "type": type, "data": data])
        }
        if implementation.onEvent == nil {
            implementation.onEvent = { type, data in
                self.notifyListeners("onebot:event", data: [ "type": type, "data": data ])
            }
        }
    }

    @objc func connect(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let ok = self.implementation.connect(call.getString("url") ?? "", id: call.getString("connectionId") ?? "")
            call.resolve(["success": ok])
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.implementation.close(id: call.getString("connectionId") ?? "")
            call.resolve(["success": true])
        }
    }

    @objc func send(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let ok = self.implementation.send(call.getString("data") ?? "", id: call.getString("connectionId") ?? "")
            call.resolve(["success": ok])
        }
    }

    @objc func findService(_ call: CAPPluginCall) {
        call.resolve([
            "success": implementation.findService()
        ])
    }

    @objc func changeIcon(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? ""
        call.resolve([
            "success": implementation.changeIcon(name)
        ])
    }

    @objc func getUsedIcon(_ call: CAPPluginCall) {
        call.resolve([
            "success": implementation.getUsedIcon({ name in
                self.notifyListeners("onebot:icon", data: [ "name": name ])
            })
        ])
    }

    @objc func getRelease(_ call: CAPPluginCall) {
        // 获取操作系统版本
        let systemVersion = ProcessInfo.processInfo.operatingSystemVersion
        let versionString = "\(systemVersion.majorVersion).\(systemVersion.minorVersion).\(systemVersion.patchVersion)"
        let isIPad = UIDevice.current.userInterfaceIdiom == .pad
        let osType = isIPad ? "iPadOS" : "iOS"
        let osInfo = "\(osType) \(versionString)"
        // 获取设备架构
        var arch = "Unknown"
        #if arch(x86_64)
        arch = "x86_64"
        #elseif arch(arm64)
        arch = "arm64"
        #elseif arch(i386)
        arch = "i386"
        #elseif arch(arm)
        arch = "arm"
        #endif
        call.resolve(["release": osInfo, "arch": arch])
    }

    @objc func getSystemInfo(_ call: CAPPluginCall) {
        if let capacitorBundle = Bundle(identifier: "io.ionic.Capacitor") {
            if let version = capacitorBundle.infoDictionary?["CFBundleShortVersionString"] as? String {
                call.resolve(["success": version])
            }
        }
    }

    @objc func getFinalRedirectUrl(_ call: CAPPluginCall) {
        let url = call.getString("data") ?? ""
        let httpUtil = HTTPUtil()
        let initialURL = URL(string: url)!
        httpUtil.getFinalRedirectedURL(for: initialURL) { finalURL in
            if let finalURL = finalURL {
                call.resolve(["url": finalURL.absoluteString])
            } else {
                print("无法获取重定向 URL")
                call.resolve(["url": url])
            }
        }
    }

    @objc func getHtml(_ call: CAPPluginCall) {
        let urlGet = call.getString("data") ?? ""
        let httpUtil = HTTPUtil()
        let url = URL(string: urlGet)!
        httpUtil.fetchContent(from: url, expectedMimeType: "text/html") { content in
            if let html = content {
                call.resolve(["data": html])
            } else {
                print("请求失败")
            }
        }
    }

    @objc func getApi(_ call: CAPPluginCall) {
        let urlGet = call.getString("data") ?? ""
        let httpUtil = HTTPUtil()
        let url = URL(string: urlGet)!
        httpUtil.fetchContent(from: url, expectedMimeType: "application/json") { content in
            if let json = content {
                if let data = json.data(using: .utf8),
                   let jsonObject = try? JSONSerialization.jsonObject(with: data, options: []),
                   let dict = jsonObject as? [String: Any] {
                    call.resolve(dict)
                } else {
                    call.reject("无效 JSON 数据")
                }
            } else {
                print("请求失败")
            }
        }
    }

    private var videoPreview: UIDocumentInteractionController?

    public func documentInteractionControllerViewControllerForPreview(
        _ controller: UIDocumentInteractionController
    ) -> UIViewController {
        bridge?.viewController ?? UIViewController()
    }

    @objc func openVideo(_ call: CAPPluginCall) {
        handleVideo(call, open: true)
    }

    @objc func downloadVideo(_ call: CAPPluginCall) {
        handleVideo(call, open: false)
    }

    private func handleVideo(_ call: CAPPluginCall, open: Bool) {
        guard let url = URL(string: call.getString("url") ?? ""),
              let scheme = url.scheme, ["http", "https"].contains(scheme),
              let ext = call.getString("ext"), ["mp4", "avi", "mkv", "flv"].contains(ext) else {
            call.reject("Invalid video")
            return
        }
        URLSession.shared.downloadTask(with: url) { location, response, error in
            guard error == nil, let location = location, let http = response as? HTTPURLResponse,
                  (200..<300).contains(http.statusCode) else {
                call.reject("Video unavailable")
                return
            }
            let file = FileManager.default.temporaryDirectory
                .appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
            do {
                try FileManager.default.moveItem(at: location, to: file)
            } catch {
                call.reject("Cannot save video")
                return
            }
            DispatchQueue.main.async {
                guard let host = self.bridge?.viewController else {
                    call.reject("No active view")
                    return
                }
                if open {
                    let preview = UIDocumentInteractionController(url: file)
                    preview.delegate = self
                    self.videoPreview = preview
                    if !preview.presentPreview(animated: true) &&
                        !preview.presentOpenInMenu(from: host.view.bounds, in: host.view, animated: true) {
                        call.reject("Cannot open video")
                        return
                    }
                } else {
                    let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
                    host.present(picker, animated: true)
                }
                call.resolve(["success": true])
            }
        }.resume()
    }

    @objc func getImageData(_ call: CAPPluginCall) {
        let urlGet = call.getString("url") ?? call.getString("data") ?? ""
        guard let url = URL(string: urlGet), !urlGet.isEmpty else {
            call.reject("缺少图片 URL 参数")
            return
        }

        let httpUtil = HTTPUtil()
        httpUtil.fetchImageDataURL(from: url) { dataUrl in
            if let dataUrl = dataUrl {
                call.resolve(["data": dataUrl])
            } else {
                call.reject("图片下载失败")
            }
        }
    }
}
