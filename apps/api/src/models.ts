import mongoose, { Schema } from 'mongoose';

const userSchema = new Schema({ email:{type:String,required:true,unique:true,lowercase:true},passwordHash:{type:String,required:true} },{timestamps:true});
const bookSchema = new Schema({ ownerId:{type:Schema.Types.ObjectId,index:true},id:{type:String,required:true,index:true},title:String,tagline:String,themeIndex:Number,coverColor:String,coverPhotoId:String,coverWallId:String,updatedAt:Number,items:Schema.Types.Mixed },{timestamps:true,strict:false});
bookSchema.index({ id: 1, ownerId: 1 }, { unique: true });
const itemSchema = new Schema({ id:{type:String,required:true,index:true},ownerId:{type:Schema.Types.ObjectId,required:true,index:true},bookId:{type:String,required:true,index:true},page:Number,kind:String,mediaId:String,mediaType:String,stickerId:String,pairMediaId:String,pairType:String,label:String,note:String,noteAt:Number,noteHidden:Boolean,x:Number,y:Number,w:Number,angle:Number,order:Number },{timestamps:true,strict:true});
const shareSchema = new Schema({ token:{type:String,unique:true,index:true},ownerId:{type:Schema.Types.ObjectId,required:true},scope:{type:String,enum:['book','page','memory'],required:true},bookId:{type:String,required:true},page:Number,itemId:String,createdAt:Number,revokedAt:Number });
export const User = mongoose.models.User ?? mongoose.model('User',userSchema);
export const BookModel = mongoose.models.Book ?? mongoose.model('Book',bookSchema);
export const ItemModel = mongoose.models.Item ?? mongoose.model('Item',itemSchema);
export const ShareModel = mongoose.models.ShareLink ?? mongoose.model('ShareLink',shareSchema);
