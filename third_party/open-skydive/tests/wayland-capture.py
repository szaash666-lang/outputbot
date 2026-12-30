"""Exercise the Portal capture decoder with synthetic GStreamer buffers, not a desktop."""

import base64
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

try:
  import gi
  gi.require_version('Gst', '1.0')
  gi.require_version('GstVideo', '1.0')
  from gi.repository import Gst, GstVideo
except (ImportError, ValueError):
  Gst = GstVideo = None

if Gst is not None:
  Gst.init(None)
HAS_GST = Gst is not None and all(
  Gst.ElementFactory.find(name) for name in ('appsrc', 'videoconvert', 'appsink')
)

spec = importlib.util.spec_from_file_location('portal', Path(__file__).resolve().parents[1] / 'desktop/wayland-portal.py')
portal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(portal)

WIDTH, HEIGHT = 2, 2
ROWS = [bytes.fromhex('010203ff050607ff'), bytes.fromhex('111213ff151617ff')]
CAPS = Gst.Caps.from_string('video/x-raw,format=BGRA,width=2,height=2,framerate=30/1') if HAS_GST else None


def raw_with_layout(offset, stride, size):
  raw = bytearray([0xee] * size)
  for i, row in enumerate(ROWS):
    start = offset + i * stride
    if 0 <= start and start + len(row) <= size:
      raw[start:start + len(row)] = row
  return bytes(raw)


def buffer_with_layout(offset, stride, size, *, metadata=True, width=WIDTH, height=HEIGHT,
                       video_format=None, planes=1):
  buf = Gst.Buffer.new_wrapped(raw_with_layout(offset, stride, size))
  if metadata:
    GstVideo.buffer_add_video_meta_full(
      buf, GstVideo.VideoFrameFlags.NONE, video_format or GstVideo.VideoFormat.BGRA, width, height, planes,
      [offset, 0, 0, 0], [stride, 0, 0, 0],
    )
  return buf


class SampleSink:
  """Feed capture() one negotiated sample without opening a PipeWire connection."""

  def __init__(self, sample):
    self.sample = sample

  def emit(self, method, timeout):
    assert method == 'try-pull-sample'
    return self.sample if timeout else None


def capture(sample):
  grabber = portal.PipeWireGrabber(Gst, -1, 123)
  grabber._pipeline = object()
  grabber._sink = SampleSink(sample)
  return grabber.capture()


VALID_LAYOUTS = [
  (0, 8, 16, False),     # Default packed layout from caps
  (0, 8, 16, True),      # Explicit packed layout
  (0, 16, 32, True),     # Uniform row padding
  (4, 16, 36, True),     # Nonzero plane offset
  (0, 16, 40, True),     # Extra bytes after the last row
  (4, 16, 28, True),     # Last row need not include padding
  (16, -16, 32, True),   # Negative row stride
  (0, 8, 24, False),     # No meta: use negotiated stride, not allocation length
]


class PackedRowsTest(unittest.TestCase):
  def test_copies_only_pixel_rows(self):
    for offset, stride, size, _ in VALID_LAYOUTS:
      with self.subTest(offset=offset, stride=stride, size=size):
        raw = raw_with_layout(offset, stride, size)
        self.assertEqual(portal._pack_bgra(raw, WIDTH, HEIGHT, offset, stride), b''.join(ROWS))

  def test_invalid_rows_are_not_returned(self):
    for offset, stride, size in [(0, 4, 32), (0, 0, 32), (40, 8, 16),
                                 (4, 16, 27), (0, -8, 16), (0, 8, 15)]:
      with self.subTest(offset=offset, stride=stride, size=size):
        with self.assertRaises(portal.PortalError) as error:
          portal._pack_bgra(raw_with_layout(offset, stride, size), WIDTH, HEIGHT, offset, stride)
        self.assertEqual(error.exception.code, 'capture_error')


@unittest.skipUnless(HAS_GST, 'GStreamer/GstVideo introspection or base plugins unavailable')
class CaptureLayoutTest(unittest.TestCase):
  def assert_pixels(self, sample):
    result = capture(sample)
    self.assertEqual({key: result[key] for key in ('width', 'height', 'format', 'nodeId')},
                     {'width': WIDTH, 'height': HEIGHT, 'format': 'bgra', 'nodeId': 123})
    self.assertEqual(base64.b64decode(result['dataBase64'], validate=True), b''.join(ROWS))

  def test_negotiated_pipeline_preserves_pixel_rows(self):
    for offset, stride, size, metadata in VALID_LAYOUTS:
      with self.subTest(offset=offset, stride=stride, size=size, metadata=metadata):
        pipeline = Gst.parse_launch(
          'appsrc name=src format=time ! videoconvert ! video/x-raw,format=BGRA ! appsink name=sink sync=false',
        )
        src = pipeline.get_by_name('src')
        src.set_property('caps', CAPS)
        try:
          self.assertNotEqual(pipeline.set_state(Gst.State.PLAYING), Gst.StateChangeReturn.FAILURE)
          self.assertEqual(src.emit('push-buffer', buffer_with_layout(offset, stride, size, metadata=metadata)),
                           Gst.FlowReturn.OK)
          sample = pipeline.get_by_name('sink').emit('try-pull-sample', 2 * Gst.SECOND)
          self.assertIsNotNone(sample)
          self.assert_pixels(sample)
        finally:
          pipeline.set_state(Gst.State.NULL)

  def test_rejects_invalid_metadata_without_reading_outside_rows(self):
    # Deliberately malformed buffers are passed to the decoder, not native converters.
    for name, args, kwargs in [
      ('overlapping rows', (0, 4, 32), {}),
      ('zero stride', (0, 0, 32), {}),
      ('offset beyond buffer', (40, 8, 16), {}),
      ('truncated last row', (4, 16, 27), {}),
      ('negative stride underflow', (0, -8, 16), {}),
      ('mismatched dimensions', (0, 16, 48), {'width': 3}),
      ('unexpected plane count', (0, 16, 32), {'planes': 2}),
      ('mismatched format', (0, 8, 16), {'video_format': GstVideo.VideoFormat.RGBA}),
      ('short default layout', (0, 8, 15), {'metadata': False}),
    ]:
      with self.subTest(name=name):
        sample = Gst.Sample.new(buffer_with_layout(*args, **kwargs), CAPS, None, None)
        with self.assertRaises(portal.PortalError) as error:
          capture(sample)
        self.assertEqual(error.exception.code, 'capture_error')

  def test_capture_requires_gstvideo_introspection(self):
    class MissingGstVideo:
      def require_version(self, namespace, version):
        if namespace == 'GstVideo':
          raise ValueError('Namespace GstVideo not available')
        gi.require_version(namespace, version)

    _, available, error = portal._load_gst(MissingGstVideo())
    self.assertFalse(available)
    self.assertIn('GstVideo', error)

  def test_legacy_video_info_parser(self):
    sample = Gst.Sample.new(buffer_with_layout(0, 8, 24, metadata=False), CAPS, None, None)
    native_info = GstVideo.VideoInfo
    if not hasattr(native_info, 'new_from_caps'):
      self.assert_pixels(sample)
      return

    # Before GStreamer 1.20, from_caps was an instance method returning bool.
    class LegacyVideoInfo:
      def from_caps(self, caps):
        self.info = native_info.new_from_caps(caps)
        return self.info is not None

      def __getattr__(self, name):
        return getattr(self.info, name)

    # Do not replace a registered GI type: GStreamer itself needs its native class.
    legacy_video = SimpleNamespace(
      VideoInfo=LegacyVideoInfo,
      VideoFormat=GstVideo.VideoFormat,
      buffer_get_video_meta=GstVideo.buffer_get_video_meta,
    )
    real_import = __import__

    def import_legacy_video(name, globals=None, locals=None, fromlist=(), level=0):
      if name == 'gi.repository' and fromlist == ('GstVideo',):
        return SimpleNamespace(GstVideo=legacy_video)
      return real_import(name, globals, locals, fromlist, level)

    with patch('builtins.__import__', import_legacy_video):
      self.assert_pixels(sample)

  def test_rejects_non_bgra_caps(self):
    caps = Gst.Caps.from_string('video/x-raw,format=RGBA,width=2,height=2,framerate=30/1')
    sample = Gst.Sample.new(buffer_with_layout(0, 8, 16, metadata=False), caps, None, None)
    with self.assertRaises(portal.PortalError) as error:
      capture(sample)
    self.assertEqual(error.exception.code, 'capture_error')


if __name__ == '__main__':
  unittest.main(verbosity=2)
