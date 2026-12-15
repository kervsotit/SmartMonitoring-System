import "./Pagination.css";

function pageItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  if (currentPage <= 5) {
    return [1, 2, 3, 4, 5, "right-gap", totalPages];
  }

  if (currentPage >= totalPages - 4) {
    return [
      1,
      "left-gap",
      ...Array.from({ length: 5 }, (_, index) => totalPages - 4 + index),
    ];
  }

  return [
    1,
    "left-gap",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "right-gap",
    totalPages,
  ];
}

export default function Pagination({ pagination, loading, onPageChange }) {
  if (!pagination) return null;

  const totalPages = Math.max(1, pagination.totalPages);
  const currentPage = Math.min(Math.max(1, pagination.currentPage), totalPages);
  const pages = pageItems(currentPage, totalPages);

  return (
    <nav aria-label="Pagination" className="pagination-controls pagination-shell">
      <button
        type="button"
        disabled={loading || !pagination.hasPreviousPage}
        onClick={() => onPageChange(pagination.currentPage - 1)}
        aria-label="Previous"
        title="Previous page"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m14.5 5-7 7 7 7" />
        </svg>
      </button>
      <div className="pagination-pages">
        {pages.map((page, index) =>
          typeof page === "number" ? (
            <button
              key={page}
              type="button"
              className={page === currentPage ? "is-current" : ""}
              aria-label={`Page ${page}`}
              aria-current={page === currentPage ? "page" : undefined}
              disabled={loading}
              onClick={() => onPageChange(page)}
            >
              {page}
            </button>
          ) : (
            <span
              className="pagination-ellipsis"
              key={`${page}-${index}`}
              aria-hidden="true"
            >
              …
            </span>
          ),
        )}
      </div>
      <button
        type="button"
        disabled={loading || !pagination.hasNextPage}
        onClick={() => onPageChange(pagination.currentPage + 1)}
        aria-label="Next"
        title="Next page"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m9.5 5 7 7-7 7" />
        </svg>
      </button>
      <span className="pagination-announcement" aria-live="polite">
        Page {currentPage} of {totalPages}; {pagination.totalRecords} records
      </span>
    </nav>
  );
}
