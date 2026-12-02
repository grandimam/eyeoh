// jove-faces: the faces in a video, a few frames a second, found with
// Apple's Vision framework, for jove design's index (docs/media-index.md,
// "Faces"). The worker joins what it prints into the faces lane
// (src/worker/faces.ts).
//
//   jove-faces <video> [frames a second, default 3]
//
// It reads the video in order (the working copy: H.264, no rotation, so
// decoding is quick and boxes need no turning) and looks at a frame every
// 1/fps seconds. It prints, on stdout:
//
//   {"durationMs": 61000, "samples": [{"ms": 0, "faces": [{"x": 0.42, "y": 0.18, "w": 0.2, "h": 0.36, "c": 0.98}]}, …]}
//
// with each box as fractions of the frame from its top left, and c how sure
// Vision is. Progress goes to stderr as "progress 0.42" lines.
import AVFoundation
import Foundation
import Vision

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(1)
}

let args = CommandLine.arguments
guard args.count >= 2 else { fail("usage: jove-faces <video> [frames a second]") }
let url = URL(fileURLWithPath: args[1])
let perSecond = args.count >= 3 ? min(10, max(0.5, Double(args[2]) ?? 3)) : 3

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

struct Face: Encodable {
  let x: Double, y: Double, w: Double, h: Double, c: Double
}
struct Sample: Encodable {
  let ms: Int
  let faces: [Face]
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
  let request = VNDetectFaceRectanglesRequest()
  let handler = VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .up, options: [:])
  // A frame Vision fails on is tried once more: its first call can fail
  // while it loads.
  if (try? handler.perform([request])) == nil, (try? handler.perform([request])) == nil { continue }
  // Vision's boxes are from the bottom left; jove's are from the top left.
  let faces = (request.results ?? []).map { o -> Face in
    let b = o.boundingBox
    return Face(x: r4(Double(b.minX)), y: r4(Double(1 - b.maxY)), w: r4(Double(b.width)), h: r4(Double(b.height)), c: r4(Double(o.confidence)))
  }
  samples.append(Sample(ms: Int((t * 1000).rounded()), faces: faces))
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
