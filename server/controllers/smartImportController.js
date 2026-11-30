import { excelExtractorService } from '../services/excelExtractorService.js';

export const analyzeUpload = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Please upload an Excel (.xlsx, .xls) or CSV file.' });
    }

    let customMapping = null;
    if (req.body.customMapping) {
      try {
        customMapping = typeof req.body.customMapping === 'string'
          ? JSON.parse(req.body.customMapping)
          : req.body.customMapping;
      } catch {}
    }

    const result = await excelExtractorService.analyzeFile({
      buffer: req.file.buffer,
      filename: req.file.originalname,
      userId: req.user._id,
      customMapping
    });

    return res.json(result);
  } catch (err) {
    console.error('Smart Excel analyze error:', err);
    return res.status(500).json({ message: err.message || 'Error parsing spreadsheet file.' });
  }
};

export const confirmSmartImport = async (req, res) => {
  try {
    const { contacts, group, category, filename } = req.body;

    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ message: 'No contacts selected for import.' });
    }

    const result = await excelExtractorService.confirmImport({
      userId: req.user._id,
      contacts,
      group: group || '',
      category: category || group || 'General',
      filename: filename || 'Smart Excel Import'
    });

    return res.json({
      message: `Successfully imported ${result.importedCount} contacts into your audience!`,
      ...result
    });
  } catch (err) {
    console.error('Smart Excel confirm error:', err);
    return res.status(500).json({ message: err.message || 'Failed to save contacts.' });
  }
};
