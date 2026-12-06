import 'dart:convert';

import 'package:file_picker/file_picker.dart';

const kMaxUploadBytes = 5 * 1024 * 1024;

const _mimeByExt = {
  'pdf': 'application/pdf',
  'doc': 'application/msword',
  'docx':
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'xls': 'application/vnd.ms-excel',
  'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'jpg': 'image/jpeg',
  'jpeg': 'image/jpeg',
  'png': 'image/png',
};

class PickedDocument {
  const PickedDocument({
    required this.name,
    required this.mime,
    required this.base64,
  });
  final String name;
  final String mime;
  final String base64;
}

/// Thrown when the chosen file exceeds [kMaxUploadBytes].
class DocumentTooLargeException implements Exception {
  const DocumentTooLargeException();
}

/// Lets the user pick a PDF / Word / Excel / image file from device storage.
/// Returns null when the picker is cancelled.
Future<PickedDocument?> pickDocumentFile() async {
  final result = await FilePicker.platform.pickFiles(
    type: FileType.custom,
    allowedExtensions: const [
      'pdf',
      'doc',
      'docx',
      'xls',
      'xlsx',
      'jpg',
      'jpeg',
      'png',
    ],
    withData: true,
  );
  final file = result?.files.single;
  final bytes = file?.bytes;
  if (file == null || bytes == null) return null;
  if (bytes.length > kMaxUploadBytes) throw const DocumentTooLargeException();
  final ext = (file.extension ?? '').toLowerCase();
  return PickedDocument(
    name: file.name,
    mime: _mimeByExt[ext] ?? 'application/octet-stream',
    base64: base64Encode(bytes),
  );
}
