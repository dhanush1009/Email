import EmailTemplate from '../models/EmailTemplate.js';

export const getTemplates = async (req, res) => {
  try {
    const templates = await EmailTemplate.find({
      $or: [{ userId: req.user._id }, { isDefault: true }, { userId: null }]
    }).sort({ createdAt: -1 });

    return res.json({ templates });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const getTemplate = async (req, res) => {
  try {
    const template = await EmailTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ message: 'Template not found' });
    return res.json(template);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const createTemplate = async (req, res) => {
  try {
    const { name, category, description, subject, html } = req.body;
    if (!name || !subject || !html) {
      return res.status(400).json({ message: 'Name, subject and HTML content are required' });
    }

    const template = await EmailTemplate.create({
      userId: req.user._id,
      name,
      category: category || 'General',
      description: description || '',
      subject,
      html,
      isDefault: false
    });

    return res.status(201).json(template);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const updateTemplate = async (req, res) => {
  try {
    const template = await EmailTemplate.findOne({ _id: req.params.id, userId: req.user._id });
    if (!template) return res.status(404).json({ message: 'Template not found or cannot be edited' });

    Object.assign(template, req.body);
    await template.save();

    return res.json(template);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const duplicateTemplate = async (req, res) => {
  try {
    const template = await EmailTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ message: 'Template not found' });

    const duplicated = await EmailTemplate.create({
      userId: req.user._id,
      name: `${template.name} (Copy)`,
      category: template.category,
      description: template.description,
      subject: template.subject,
      html: template.html,
      isDefault: false
    });

    return res.status(201).json(duplicated);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const deleteTemplate = async (req, res) => {
  try {
    const template = await EmailTemplate.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!template) return res.status(404).json({ message: 'Template not found or cannot be deleted' });
    return res.json({ message: 'Template deleted' });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
