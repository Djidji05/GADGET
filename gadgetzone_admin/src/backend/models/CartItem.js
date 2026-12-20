import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';
import Cart from './Cart.js';
import Product from './Product.js';

const CartItem = sequelize.define('CartItem', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  cartId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: Cart,
      key: 'id'
    }
  },
  productId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: Product,
      key: 'id'
    }
  },
  offerId: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'offers',
      key: 'id'
    }
  },
  quantity: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  unitPrice: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false
  },
  subtotal: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true
  }
}, {
  tableName: 'cart_items',
  timestamps: true,
  indexes: [
    { fields: ['cartId'] },
    { fields: ['productId'] },
    { fields: ['offerId'] }
  ]
});

export default CartItem;
