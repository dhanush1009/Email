import EmailTemplate from '../models/EmailTemplate.js';
import { sanitizeEmailHtml } from '../utils/sanitizeHtml.js';
import { safeErrorMessage } from '../utils/crypto.js';
import { isValidObjectId, clampPagination } from '../utils/validators.js';

export const getTemplates = async (req, res) => {
  try {
    const { page = 1, limit = 100 } = req.query;
    const { limit: safeLimit, skip } = clampPagination(page, limit, 200);

    const query = {
      $or: [{ userId: req.user._id }, { isDefault: true }, { userId: null }]
    };

    const [templates, total] = await Promise.all([
      EmailTemplate.find(query).sort({ createdAt: -1 }).skip(skip).limit(safeLimit),
      EmailTemplate.countDocuments(query)
    ]);

    return res.json({ templates, total });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch templates.') });
  }
};

export const getTemplate = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid template ID.' });
    }

    const template = await EmailTemplate.findOne({
      _id: req.params.id,
      $or: [{ userId: req.user._id }, { isDefault: true }, { userId: null }]
    });

    if (!template) return res.status(404).json({ message: 'Template not found' });
    return res.json(template);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch template.') });
  }
};

export const createTemplate = async (req, res) => {
  try {
    const { name, category, description, subject, html, format } = req.body;
    if (!name || !subject || !html) {
      return res.status(400).json({ message: 'Name, subject and HTML content are required' });
    }

    const template = await EmailTemplate.create({
      userId: req.user._id,
      name: String(name).trim(),
      category: category ? String(category).trim() : 'General',
      description: description ? String(description).trim() : '',
      subject: String(subject).trim(),
      format: format === 'html' ? 'html' : 'text',
      html: sanitizeEmailHtml(String(html)),
      isDefault: false
    });

    return res.status(201).json(template);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to create template.') });
  }
};

export const updateTemplate = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid template ID.' });
    }

    const template = await EmailTemplate.findOne({ _id: req.params.id, userId: req.user._id });
    if (!template) return res.status(404).json({ message: 'Template not found or cannot be edited' });

    // Whitelist editable fields (never permit modifying userId or isDefault)
    const { name, category, description, subject, html, format } = req.body || {};
    if (name !== undefined) template.name = String(name).trim();
    if (category !== undefined) template.category = String(category).trim();
    if (description !== undefined) template.description = String(description || '').trim();
    if (subject !== undefined) template.subject = String(subject).trim();
    if (format !== undefined && ['text', 'html'].includes(format)) template.format = format;
    if (html !== undefined) template.html = sanitizeEmailHtml(String(html));

    await template.save();
    return res.json(template);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to update template.') });
  }
};

export const duplicateTemplate = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid template ID.' });
    }

    const template = await EmailTemplate.findOne({
      _id: req.params.id,
      $or: [{ userId: req.user._id }, { isDefault: true }, { userId: null }]
    });
    if (!template) return res.status(404).json({ message: 'Template not found' });

    const duplicated = await EmailTemplate.create({
      userId: req.user._id,
      name: `${template.name} (Copy)`,
      category: template.category,
      description: template.description,
      subject: template.subject,
      format: template.format || 'text',
      html: template.html,
      isDefault: false
    });

    return res.status(201).json(duplicated);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to duplicate template.') });
  }
};

export const deleteTemplate = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid template ID.' });
    }
    const template = await EmailTemplate.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!template) return res.status(404).json({ message: 'Template not found or cannot be deleted' });
    return res.json({ message: 'Template deleted' });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to delete template.') });
  }
};
