import AccountPanel from "./AccountPanel";
import CheckoutPanel from "./CheckoutPanel";
import PaymentResult from "./PaymentResult";
import { useCallback, useEffect, useMemo, useState } from "react";
import "./App.css";
import { getProducts, getCategories, getBrands } from "./api";

const CART_STORAGE_KEY = "zq_health_beauty_cart_v1";

const categoryStyles = [
  "category-one",
  "category-two",
  "category-three",
];

function formatPrice(price, currency = "ZAR") {
  const amount = Number(price);

  if (!Number.isFinite(amount)) {
    return "Price unavailable";
  }

  try {
    return new Intl.NumberFormat("en-ZA", {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function loadSavedCart() {
  try {
    const savedCart = localStorage.getItem(CART_STORAGE_KEY);

    if (!savedCart) return [];

    const parsedCart = JSON.parse(savedCart);

    if (!Array.isArray(parsedCart)) return [];

    return parsedCart
      .filter((item) =>
        item &&
        (typeof item.id === "string" || typeof item.id === "number") &&
        typeof item.name === "string" &&
        Number.isFinite(Number(item.price)) &&
        Number(item.price) >= 0 &&
        Number.isInteger(Number(item.quantity)) &&
        Number(item.quantity) > 0
      )
      .map((item) => ({
        id: item.id,
        sku: item.sku ?? null,
        name: item.name,
        slug: item.slug ?? null,
        description: item.description ?? "",
        price: item.price,
        compare_at_price: item.compare_at_price ?? null,
        currency_code: item.currency_code || "ZAR",
        image_url: item.image_url ?? null,
        category_id: item.category_id ?? null,
        brand_id: item.brand_id ?? null,
        is_featured: Boolean(item.is_featured),
        quantity: Number(item.quantity),
      }));
  } catch (error) {
    console.error("Could not restore the saved ZQ cart:", error);
    return [];
  }
}

function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [products, setProducts] = useState([]);

  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedBrand, setSelectedBrand] = useState("");
  const [sortOption, setSortOption] = useState("featured");

  const [selectedProduct, setSelectedProduct] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [quantity, setQuantity] = useState(1);
  const [cart, setCart] = useState(loadSavedCart);
  const [cartMessage, setCartMessage] = useState("");

  const [loading, setLoading] = useState(true);
  const [catalogueError, setCatalogueError] = useState("");

  const closeMenu = () => setMenuOpen(false);

  const loadCatalogue = useCallback(async () => {
    setLoading(true);
    setCatalogueError("");

    const results = await Promise.allSettled([
      getCategories(),
      getProducts({ limit: 100 }),
      getBrands(),
    ]);

    const errors = [];

    if (results[0].status === "fulfilled") {
      setCategories(results[0].value);
    } else {
      setCategories([]);
      errors.push("Categories could not be loaded.");
    }

    if (results[1].status === "fulfilled") {
      setProducts(results[1].value);
    } else {
      setProducts([]);
      errors.push("Products could not be loaded.");
    }

    if (results[2].status === "fulfilled") {
      setBrands(results[2].value);
    } else {
      setBrands([]);
      errors.push("Brand information could not be loaded.");
    }

    setCatalogueError(errors.join(" "));
    setLoading(false);
  }, []);

  useEffect(() => {
  if (window.location.pathname === "/payment-result") {
    return;
  }

  loadCatalogue();
}, [loadCatalogue]);

  useEffect(() => {
    try {
      localStorage.setItem(
        CART_STORAGE_KEY,
        JSON.stringify(cart)
      );
    } catch (error) {
      console.error("Could not save the ZQ cart:", error);
    }
  }, [cart]);

  const getCategoryName = useCallback((categoryId) => {
    const category = categories.find(
      (item) => String(item.id) === String(categoryId)
    );

    return category?.name || "ZQ Collection";
  }, [categories]);

  const getBrandName = useCallback((brandId) => {
    const brand = brands.find(
      (item) => String(item.id) === String(brandId)
    );

    return brand?.name || "";
  }, [brands]);

  const visibleProducts = useMemo(() => {
    let result = [...products];

    if (selectedCategory !== null) {
      result = result.filter(
        (product) =>
          String(product.category_id) === String(selectedCategory)
      );
    }

    if (selectedBrand !== "") {
      result = result.filter(
        (product) =>
          String(product.brand_id) === String(selectedBrand)
      );
    }

    const search = searchQuery.trim().toLowerCase();

    if (search) {
      result = result.filter((product) => {
        const brandName = getBrandName(product.brand_id);

        const searchableText = [
          product.name,
          product.description,
          product.sku,
          product.slug,
          brandName,
          getCategoryName(product.category_id),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return searchableText.includes(search);
      });
    }

    result.sort((a, b) => {
      switch (sortOption) {
        case "price-low":
          return Number(a.price) - Number(b.price);

        case "price-high":
          return Number(b.price) - Number(a.price);

        case "name":
          return String(a.name).localeCompare(String(b.name));

        case "featured":
        default:
          return Number(Boolean(b.is_featured)) -
            Number(Boolean(a.is_featured));
      }
    });

    return result;
  }, [
    products,
    selectedCategory,
    selectedBrand,
    searchQuery,
    sortOption,
    getBrandName,
    getCategoryName,
  ]);

  const clearFilters = () => {
    setSelectedCategory(null);
    setSelectedBrand("");
    setSearchQuery("");
    setSortOption("featured");
  };

  const scrollToProducts = () => {
    window.setTimeout(() => {
      document.getElementById("products")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 50);
  };

  const openProduct = (product) => {
    setSelectedProduct(product);
    setQuantity(1);
    setCartMessage("");

    scrollToProducts();
  };

  const closeProduct = () => {
    setSelectedProduct(null);
    setQuantity(1);
    setCartMessage("");
    scrollToProducts();
  };

  const addToCart = () => {
    if (!selectedProduct || quantity < 1) return;

    setCart((currentCart) => {
      const existingItem = currentCart.find(
        (item) => String(item.id) === String(selectedProduct.id)
      );

      if (existingItem) {
        return currentCart.map((item) =>
          String(item.id) === String(selectedProduct.id)
            ? { ...item, quantity: item.quantity + quantity }
            : item
        );
      }

      return [
        ...currentCart,
        {
          ...selectedProduct,
          quantity,
        },
      ];
    });

    setCartMessage(
      `${selectedProduct.name} added to your cart.`
    );
  };

  const removeFromCart = (productId) => {
    setCart((currentCart) =>
      currentCart.filter(
        (item) => String(item.id) !== String(productId)
      )
    );
  };

  const cartCount = cart.reduce(
    (total, item) => total + item.quantity,
    0
  );

  const cartSubtotal = cart.reduce(
    (total, item) =>
      total + Number(item.price) * item.quantity,
    0
  );

  const searchStyles = {
    width: "100%",
    maxWidth: "650px",
    margin: "30px auto 0",
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "8px 12px 8px 18px",
    background: "#ffffff",
    border: "1px solid #dce1d8",
    borderRadius: "6px",
  };

  const searchInputStyles = {
    flex: 1,
    minWidth: 0,
    padding: "12px 0",
    border: "none",
    outline: "none",
    background: "transparent",
    color: "#25372e",
    fontFamily: "inherit",
    fontSize: "14px",
  };

  const catalogueSelectStyles = {
    minWidth: "160px",
    padding: "11px 13px",
    border: "1px solid #dce1d8",
    borderRadius: "5px",
    background: "#ffffff",
    color: "#25372e",
    fontFamily: "inherit",
    fontSize: "13px",
    cursor: "pointer",
  };

  if (window.location.pathname === "/payment-result") {
  return <PaymentResult />;
}

  return (
    <div className="website">
      <div className="announcement">
        WELCOME TO ZQ HEALTH & BEAUTY
      </div>

      <header className="header">
        <a href="#home" className="logo" onClick={closeMenu}>
  <img
    src="/zq-logo.jpg"
    alt="ZQ Health & Beauty"
    className="store-brand-logo"
  />
</a>

        <button
          className="menu-toggle"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label="Toggle navigation"
          aria-expanded={menuOpen}
        >
          {menuOpen ? "✕" : "☰"}
        </button>

        <nav className={menuOpen ? "nav open" : "nav"}>
          <a href="#home" onClick={closeMenu}>Home</a>
          <a href="#categories" onClick={closeMenu}>Categories</a>
          <a href="#products" onClick={closeMenu}>Shop</a>
          <a href="#about" onClick={closeMenu}>About Us</a>
          <a href="#store" onClick={closeMenu}>Our Store</a>
          <a href="#contact" onClick={closeMenu}>Contact</a>
        </nav>

        <div className="header-actions">
          <button
  type="button"
  className="header-button account-header-button"
  onClick={() => {
    closeMenu();
    setAccountOpen(true);
  }}
>
  My Account
</button>
          <a href="#products" className="header-button">
            Explore Shop
          </a>

          <a href="#cart" className="cart-indicator">
            Cart ({cartCount})
          </a>
        </div>
      </header>

      <AccountPanel
  isOpen={accountOpen}
  onClose={() => setAccountOpen(false)}
/>

<CheckoutPanel
  isOpen={checkoutOpen}
  onClose={() => setCheckoutOpen(false)}
  cart={cart}
  cartSubtotal={cartSubtotal}
  onOpenAccount={() => setAccountOpen(true)}
  onOrderPlaced={() => {
    setCart([]);
    setCartMessage("");
  }}
/>

      <main>
        {/* HERO */}
        <section className="hero" id="home">
          <div className="hero-content">
            <span className="eyebrow">
              YOUR WELLNESS. YOUR BEAUTY. YOUR WAY.
            </span>

            <h1>
              Discover a More
              <span> Beautiful You.</span>
            </h1>

            <p>
              Welcome to ZQ Health and Beauty.
              Explore a carefully curated destination
              for health, beauty and everyday self-care.
            </p>

            <div className="hero-actions">
              <a href="#products" className="primary-button">
                Explore Our Collection
              </a>

              <a href="#about" className="secondary-button">
                Discover ZQ
              </a>
            </div>

            <div className="hero-note">
              <span>✦</span>
              Your destination for health and beauty
            </div>
          </div>

          <div className="hero-art">
            <div className="art-circle">
  <div className="art-inner">
    <img
      src="/zq-logo.jpg"
      alt="ZQ Health & Beauty official logo"
      className="hero-brand-logo"
    />
  </div>
</div>

            <div className="floating-note note-one">
              <span>✧</span> Beauty
            </div>

            <div className="floating-note note-two">
              Wellness & Care
            </div>
          </div>
        </section>

        {/* BENEFITS */}
        <section className="benefits">
          <div>
            <span>✦</span>
            <p>Beauty & Personal Care</p>
          </div>

          <div>
            <span>✧</span>
            <p>Health & Wellness</p>
          </div>

          <div>
            <span>◇</span>
            <p>Shopping Made Simple</p>
          </div>
        </section>

        {/* CATEGORIES */}
        <section className="categories section" id="categories">
          <div className="section-heading">
            <span className="eyebrow">EXPLORE ZQ</span>
            <h2>Discover Our Categories</h2>
            <p>
              Explore the categories available in the ZQ catalogue.
            </p>
          </div>

          {loading && categories.length === 0 ? (
            <div className="catalogue-message">
              Loading categories...
            </div>
          ) : categories.length > 0 ? (
            <div className="category-grid">
              {categories.map((category, index) => (
                <button
                  type="button"
                  key={category.id}
                  className={`category-card ${
                    categoryStyles[index % categoryStyles.length]
                  } ${
                    String(selectedCategory) === String(category.id)
                      ? "category-selected"
                      : ""
                  }`}
                  onClick={() => {
                    setSelectedCategory(
                      String(selectedCategory) === String(category.id)
                        ? null
                        : category.id
                    );

                    setSelectedProduct(null);
                    setSearchQuery("");
                    scrollToProducts();
                  }}
                >
                  <span className="category-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <div>
                    <h3>{category.name}</h3>
                    <p>
                      {category.description ||
                        "Explore this ZQ collection."}
                    </p>
                  </div>

                  <span className="category-arrow">↗</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="catalogue-message">
              No active categories are available yet.
            </div>
          )}
        </section>

        {/* PRODUCTS */}
        <section className="products-section section" id="products">
          <div className="section-heading">
            <span className="eyebrow">THE ZQ COLLECTION</span>
            <h2>
              {selectedProduct
                ? "Product Details"
                : "Find What You're Looking For"}
            </h2>

            <p>
              {selectedProduct
                ? "Everything you need to know about this product."
                : "Search our collection or explore products by category and brand."}
            </p>

            {!selectedProduct && (
              <div style={searchStyles}>
                <span
                  aria-hidden="true"
                  style={{ fontSize: "19px", color: "#bd9a5d" }}
                >
                  ⌕
                </span>

                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) =>
                    setSearchQuery(event.target.value)
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setSearchQuery("");
                    }
                  }}
                  placeholder="Search products, brands or keywords..."
                  aria-label="Search products, brands or keywords"
                  style={searchInputStyles}
                />

                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#183c2e",
                      cursor: "pointer",
                      fontSize: "19px",
                      padding: "5px",
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            )}
          </div>

          {catalogueError && (
            <div className="catalogue-error" role="alert">
              <p>{catalogueError}</p>
              <button type="button" onClick={loadCatalogue}>
                Try Again
              </button>
            </div>
          )}

          {/* PRODUCT DETAILS */}
          {selectedProduct ? (
            <div className="product-detail-panel">
              <button
                type="button"
                className="back-to-products"
                onClick={closeProduct}
              >
                ← Back to Products
              </button>

              <div className="product-detail-layout">
                <div className="product-detail-image">
                  <div className="product-image-placeholder">
                    ZQ
                  </div>

                  {selectedProduct.image_url && (
                    <img
                      src={selectedProduct.image_url}
                      alt={selectedProduct.name}
                      onError={(event) => {
                        event.currentTarget.style.display = "none";
                      }}
                    />
                  )}
                </div>

                <div className="product-detail-information">
                  <span className="product-category">
                    {getCategoryName(selectedProduct.category_id)}
                  </span>

                  {getBrandName(selectedProduct.brand_id) && (
                    <p style={{
                      color: "#777e76",
                      fontSize: "13px",
                      marginBottom: "12px",
                    }}>
                      Brand: <strong style={{ color: "#183c2e" }}>
                        {getBrandName(selectedProduct.brand_id)}
                      </strong>
                    </p>
                  )}

                  {selectedProduct.is_featured && (
                    <span className="detail-featured-label">
                      Featured product
                    </span>
                  )}

                  <h2>{selectedProduct.name}</h2>

                  <p className="detail-description">
                    {selectedProduct.description ||
                      "Discover this product from ZQ Health and Beauty."}
                  </p>

                  <div className="detail-price">
                    {formatPrice(
                      selectedProduct.price,
                      selectedProduct.currency_code
                    )}
                  </div>

                  {selectedProduct.compare_at_price !== null &&
                    selectedProduct.compare_at_price !== undefined &&
                    Number(selectedProduct.compare_at_price) >
                      Number(selectedProduct.price) && (
                      <p className="detail-old-price">
                        Previous price:{" "}
                        {formatPrice(
                          selectedProduct.compare_at_price,
                          selectedProduct.currency_code
                        )}
                      </p>
                    )}

                  <div className="quantity-control">
                    <span>Quantity</span>

                    <div className="quantity-buttons">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        disabled={quantity <= 1}
                        onClick={() =>
                          setQuantity((current) =>
                            Math.max(1, current - 1)
                          )
                        }
                      >
                        −
                      </button>

                      <span>{quantity}</span>

                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() =>
                          setQuantity((current) => current + 1)
                        }
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="add-to-cart-button"
                    onClick={addToCart}
                  >
                    Add to Cart
                  </button>

                  {cartMessage && (
                    <p className="cart-success-message" role="status">
                      {cartMessage}
                    </p>
                  )}

                  <button
                    type="button"
                    className="back-to-products"
                    onClick={closeProduct}
                    style={{ display: "block", marginTop: "20px" }}
                  >
                    Continue Shopping →
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="product-toolbar">
                <div className="product-filter">
                  <button
                    type="button"
                    className={
                      selectedCategory === null
                        ? "filter-button active"
                        : "filter-button"
                    }
                    onClick={() => setSelectedCategory(null)}
                  >
                    All Products
                  </button>

                  {categories.map((category) => (
                    <button
                      type="button"
                      key={category.id}
                      className={
                        String(selectedCategory) === String(category.id)
                          ? "filter-button active"
                          : "filter-button"
                      }
                      onClick={() =>
                        setSelectedCategory(category.id)
                      }
                    >
                      {category.name}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="refresh-button"
                  onClick={loadCatalogue}
                  disabled={loading}
                >
                  {loading ? "Refreshing..." : "↻ Refresh"}
                </button>
              </div>

              {/* BRAND AND SORT CONTROLS */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                  margin: "20px 0",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "10px",
                  }}
                >
                  <label
                    htmlFor="brand-filter"
                    style={{
                      fontSize: "13px",
                      color: "#777e76",
                    }}
                  >
                    Brand:
                  </label>

                  <select
                    id="brand-filter"
                    value={selectedBrand}
                    onChange={(event) =>
                      setSelectedBrand(event.target.value)
                    }
                    style={catalogueSelectStyles}
                  >
                    <option value="">All Brands</option>

                    {brands.map((brand) => (
                      <option
                        key={brand.id}
                        value={String(brand.id)}
                      >
                        {brand.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "10px",
                  }}
                >
                  <label
                    htmlFor="product-sort"
                    style={{
                      fontSize: "13px",
                      color: "#777e76",
                    }}
                  >
                    Sort by:
                  </label>

                  <select
                    id="product-sort"
                    value={sortOption}
                    onChange={(event) =>
                      setSortOption(event.target.value)
                    }
                    style={catalogueSelectStyles}
                  >
                    <option value="featured">Featured</option>
                    <option value="price-low">Price: Low to High</option>
                    <option value="price-high">Price: High to Low</option>
                    <option value="name">Name: A–Z</option>
                  </select>
                </div>

                {(selectedCategory !== null ||
                  selectedBrand !== "" ||
                  searchQuery ||
                  sortOption !== "featured") && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#183c2e",
                      fontSize: "13px",
                      fontWeight: "600",
                      cursor: "pointer",
                      textDecoration: "underline",
                      padding: "8px",
                    }}
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              {loading ? (
                <div className="catalogue-message">
                  <span className="loading-spinner" />
                  Loading products from ZQ catalogue...
                </div>
              ) : visibleProducts.length > 0 ? (
                <>
                  <p style={{
                    color: "#777e76",
                    fontSize: "12px",
                    marginBottom: "20px",
                  }}>
                    Showing {visibleProducts.length} product
                    {visibleProducts.length === 1 ? "" : "s"}
                  </p>

                  <div className="product-grid">
                    {visibleProducts.map((product) => (
                      <article
                        className="product-card"
                        key={product.id}
                      >
                        <button
                          type="button"
                          className="product-card-open"
                          onClick={() => openProduct(product)}
                          aria-label={`View ${product.name}`}
                        >
                          <div className="product-image">
                            <div className="product-image-placeholder">
                              ZQ
                            </div>

                            {product.image_url && (
                              <img
                                src={product.image_url}
                                alt={product.name}
                                loading="lazy"
                                onError={(event) => {
                                  event.currentTarget.style.display = "none";
                                }}
                              />
                            )}

                            {product.is_featured && (
                              <span className="featured-label">
                                Featured
                              </span>
                            )}
                          </div>

                          <div className="product-information">
                            <span className="product-category">
                              {getCategoryName(product.category_id)}
                            </span>

                            {getBrandName(product.brand_id) && (
                              <p style={{
                                color: "#777e76",
                                fontSize: "11px",
                                marginBottom: "8px",
                              }}>
                                {getBrandName(product.brand_id)}
                              </p>
                            )}

                            <h3>{product.name}</h3>

                            <p className="product-description">
                              {product.description ||
                                "Discover this product from ZQ Health and Beauty."}
                            </p>

                            <div className="product-pricing">
                              <strong>
                                {formatPrice(
                                  product.price,
                                  product.currency_code
                                )}
                              </strong>

                              {product.compare_at_price !== null &&
                                product.compare_at_price !== undefined &&
                                Number(product.compare_at_price) >
                                  Number(product.price) && (
                                  <span className="old-price">
                                    {formatPrice(
                                      product.compare_at_price,
                                      product.currency_code
                                    )}
                                  </span>
                                )}
                            </div>

                            <span className="view-product-link">
                              View Details →
                            </span>
                          </div>
                        </button>
                      </article>
                    ))}
                  </div>
                </>
              ) : (
                <div className="empty-products">
                  <span className="empty-products-symbol">ZQ</span>

                  <h3>
                    {searchQuery
                      ? "No matching products found."
                      : selectedBrand
                        ? "No products found for this brand."
                        : selectedCategory !== null
                          ? "No products in this category yet."
                          : "Our collection is coming soon."}
                  </h3>

                  <p>
                    {searchQuery
                      ? "Try another product name, brand or keyword."
                      : "Try changing your filters or exploring the full collection."}
                  </p>

                  {(selectedCategory !== null ||
                    selectedBrand !== "" ||
                    searchQuery) && (
                    <button
                      type="button"
                      className="primary-button"
                      onClick={clearFilters}
                    >
                      View All Products
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {/* CART */}
        <section className="cart-summary section" id="cart">
          <div className="section-heading">
            <span className="eyebrow">YOUR ZQ SHOPPING</span>
            <h2>Your Shopping Cart</h2>
            <p>
              Review the products you have added to your cart.
            </p>
          </div>

          {cart.length === 0 ? (
            <div className="empty-cart">
              <h3>Your cart is currently empty.</h3>
              <p>
                Explore our collection and add products to get started.
              </p>
              <a href="#products" className="primary-button">
                Explore Products
              </a>
            </div>
          ) : (
            <div className="cart-items">
              {cart.map((item) => (
                <div className="cart-item" key={item.id}>
                  <div>
                    <h3>{item.name}</h3>
                    <p>Quantity: {item.quantity}</p>
                  </div>

                  <strong>
                    {formatPrice(
                      Number(item.price) * item.quantity,
                      item.currency_code
                    )}
                  </strong>

                  <button
                    type="button"
                    className="remove-cart-item"
                    onClick={() => removeFromCart(item.id)}
                  >
                    Remove
                  </button>
                </div>
              ))}

              <div className="cart-total">
                <span>Subtotal</span>
                <strong>
                  {formatPrice(cartSubtotal)}
                </strong>
              </div>

              <button
  type="button"
  className="zq-checkout-submit"
  onClick={() => setCheckoutOpen(true)}
>
  Proceed to Checkout
</button>

              <p className="cart-note">
  Your cart is saved in this browser. You can review your
  order and choose delivery or collection at checkout.
</p>
            </div>
          )}
        </section>

        {/* ABOUT */}
        <section className="about section" id="about">
          <div className="about-decoration">
  <img
    src="/zq-logo.jpg"
    alt="ZQ Health & Beauty official logo"
    className="about-brand-logo"
  />
</div>

          <div className="about-content">
            <span className="eyebrow">THE ZQ EXPERIENCE</span>
            <h2>More Than Shopping. A Lifestyle.</h2>

            <p>
              At ZQ Health and Beauty, we believe that
              looking after yourself should be an enjoyable
              part of everyday life.
            </p>

            <p>
              Our goal is to bring health, beauty and
              personal care together through a convenient
              shopping experience, both online and in store.
            </p>

            <a href="#contact" className="primary-button">
              Get In Touch
            </a>
          </div>
        </section>

        
        {/* STORE */}
        <section className="store section" id="store">
          <div className="store-content">
            <span className="eyebrow">ONLINE & IN PERSON</span>
            <h2>Experience ZQ Beyond The Screen.</h2>
            <p>
              Prefer shopping in person? ZQ Health and Beauty
              also has a physical retail store.
            </p>
            <p>
              Visit us and experience our products and services
              in person.
            </p>
          </div>

          <div className="store-panel">
            <span className="store-icon">⌖</span>
            <h3>Visit Our Physical Store</h3>

            <div className="store-details">
              <p className="store-detail-label">Our Address</p>
              <p>
                187 Helen Joseph St<br />
                Johannesburg, 2001,<br />
                Gauteng, South Africa
              </p>

              <p className="store-detail-label">Opening Hours</p>
              <p>
                Monday – Friday: 08:00 – 18:00<br />
                Saturday: 08:00 – 14:00<br />
                Sunday: Closed<br />
                Public Holidays: Closed
              </p>
            </div>
          </div>


          <div className="store-map">
            <iframe
              title="Find ZQ Health and Beauty"
              src="https://www.google.com/maps?q=187+Helen+Joseph+St,+Johannesburg,+2001,+Gauteng,+South+Africa&output=embed"
              width="100%"
              height="400"
              style={{ border: 0 }}
              loading="lazy"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
            />
            <a
              href="https://www.google.com/maps/search/?api=1&query=187+Helen+Joseph+St,+Johannesburg,+2001,+Gauteng,+South+Africa"
              target="_blank"
              rel="noopener noreferrer"
              className="contact-action"
            >
              Get Directions
            </a>
          </div>

        </section>

        {/* CONTACT */}
        <section className="contact section" id="contact">
          <span className="eyebrow">LET'S CONNECT</span>
          <h2>We'd Love To Hear From You.</h2>
          <p>
            Have a question about ZQ Health and Beauty?
            Get in touch with our team.
          </p>

          <div className="contact-details">
            
<div className="contact-detail">
  <h3>Call Us Directly</h3>
  <p>Speak to our team directly.</p>
  <a className="contact-action" href="tel:+27738603089">
    Call ZQ Now
  </a>
</div>

<div className="contact-detail">
  <h3>WhatsApp Us</h3>
  <p>Send us a message on WhatsApp.</p>
  <a
    className="contact-action"
    href="https://wa.me/27738603089"
    target="_blank"
    rel="noopener noreferrer"
  >
    Chat on WhatsApp
  </a>
</div>


            <div className="contact-detail">
              <h3>Email</h3>
              <p>Email address to be confirmed</p>
            </div>
          </div>
        </section>

      </main>

      <footer className="footer">
        <div className="footer-brand">
  <img
    src="/zq-logo.jpg"
    alt="ZQ Health & Beauty official logo"
    className="footer-brand-logo"
  />
</div>

        <p>Your wellness. Your beauty. Your way.</p>

        <div className="footer-bottom">
          © {new Date().getFullYear()} ZQ Health and Beauty.
          All rights reserved.
        </div>
      </footer>
    </div>
  );
}

export default App;
