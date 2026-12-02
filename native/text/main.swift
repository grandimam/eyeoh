// jove-text: the text on screen in a video (slides, code, a product's name,
// a title), a frame a second, read with Apple's Vision framework, for jove
// design's index (docs/media-index.md). The worker joins what it prints
// into the text lane (src/worker/text.ts).
//
//   jove-text <video> [frames a second, default 1]
//
// It reads the working copy in order and reads a frame every 1/fps seconds.
// It prints, on stdout:
//
//   {"durationMs": 61000, "samples": [{"ms": 0, "texts": [{"t": "Ship faster", "x": 0.1, "y": 0.05, "w": 0.4, "h": 0.08, "c": 1}]}, …]}
//
// each box as fractions of the frame from its top left, c how sure Vision
// is. Progress goes to stderr as "progress 0.42" lines.
import AVFoundation
import Foundation
import Vision

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(1)
}

let args = CommandLine.arguments
guard args.count >= 2 else { fail("usage: jove-text <video> [frames a second]") }
let url = URL(fileURLWithPath: args[1])
let perSecond = args.count >= 3 ? min(4, max(0.25, Double(args[2]) ?? 1)) : 1

let asset = AVURLAsset(url: url)
guard let track = asset.tracks(withMediaType: .video).first else { fail("no video in \(url.path)") }
let duration = CMTimeGetSeconds(asset.duration)
let reader: AVAssetReader
do {
  reader = try AVAssetReader(asset: asset)
} catch {
  fail("can't read \(url.path): \(error.localizedDescription)")
}
let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange])
output.alwaysCopiesSampleData = false
reader.add(output)
guard reader.startReading() else { fail("can't read \(url.path): \(reader.error?.localizedDescription ?? "unknown")") }

struct Seen: Encodable {
  let t: String
  let x: Double, y: Double, w: Double, h: Double, c: Double
}
struct Sample: Encodable {
  let ms: Int
  let texts: [Seen]
}
struct Found: Encodable {
  let durationMs: Int
  let samples: [Sample]
}

func r4(_ v: Double) -> Double { (v * 10000).rounded() / 10000 }

var samples: [Sample] = []
let step = 1 / perSecond
var next = 0.0
var reported = -1.0
while let buffer = output.copyNextSampleBuffer() {
  let t = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(buffer))
  guard t + 0.001 >= next, let pixels = CMSampleBufferGetImageBuffer(buffer) else { continue }
  while next <= t + 0.001 { next += step }
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.usesLanguageCorrection = true
  request.minimumTextHeight = 0.02 // smaller than this can't be read on a phone anyway
  let handler = VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .up, options: [:])
  // Tried once more if it fails: its first call can fail while it loads.
  if (try? handler.perform([request])) == nil, (try? handler.perform([request])) == nil { continue }
  // The biggest 40 runs of text: a screen of code is mostly noise.
  let seen = (request.results ?? []).compactMap { o -> Seen? in
    guard let top = o.topCandidates(1).first else { return nil }
    let b = o.boundingBox
    return Seen(t: top.string, x: r4(Double(b.minX)), y: r4(Double(1 - b.maxY)), w: r4(Double(b.width)), h: r4(Double(b.height)), c: r4(Double(top.confidence)))
  }.sorted { $0.w * $0.h > $1.w * $1.h }.prefix(40)
  samples.append(Sample(ms: Int((t * 1000).rounded()), texts: Array(seen)))
  if duration > 0, t / duration - reported >= 0.02 {
    reported = t / duration
    FileHandle.standardError.write(Data(String(format: "progress %.3f\n", min(1, t / duration)).utf8))
  }
}
if reader.status == .failed { fail("reading \(url.path) failed: \(reader.error?.localizedDescription ?? "unknown")") }

do {
  let data = try JSONEncoder().encode(Found(durationMs: Int((duration * 1000).rounded()), samples: samples))
  FileHandle.standardOutput.write(data)
} catch {
  fail("couldn't write what was found: \(error.localizedDescription)")
}
