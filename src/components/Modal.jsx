export default function Modal({ title, onClose, children }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ fontSize: 17, margin: 0 }}>{title}</h2>
          <button className="btn" onClick={onClose} aria-label="Fechar" style={{ padding: '4px 10px' }}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
